'use strict';
// Tira o texto de um documento, tudo neste PC. O PDF lê-se com o leitor do próprio Chromium; o Word, Excel, PowerPoint e OpenDocument são zips com XML dentro.
const fs = require('node:fs'), zlib = require('node:zlib');
const MB = 2 ** 20, PLAIN = ['txt', 'md', 'csv', 'log', 'rtf'], ZIPS = ['docx', 'xlsx', 'pptx', 'ppsx', 'odt', 'ods', 'odp', 'epub'];
const fail = (code) => Object.assign(new Error(code), { code });

// Abre só as peças pedidas, com um teto por peça e no total: um zip pequeno pode esconder gigabytes.
function unzip(buf, want, max = 40 * MB) {
  let end = buf.length - 22; for (; end >= 0 && end > buf.length - 65_558; end--) if (buf.readUInt32LE(end) === 0x06054b50) break;
  if (end < 0 || buf.readUInt32LE(end) !== 0x06054b50) throw fail('bad');
  let at = buf.readUInt32LE(end + 16), left = max; const out = new Map();
  for (let i = buf.readUInt16LE(end + 10); i > 0 && at + 46 <= buf.length && buf.readUInt32LE(at) === 0x02014b50; i--) {
    const flags = buf.readUInt16LE(at + 8), how = buf.readUInt16LE(at + 10), size = buf.readUInt32LE(at + 20), nl = buf.readUInt16LE(at + 28), skip = nl + buf.readUInt16LE(at + 30) + buf.readUInt16LE(at + 32), pos = buf.readUInt32LE(at + 42), name = buf.toString('utf8', at + 46, at + 46 + nl);
    at += 46 + skip;
    if (!want.test(name)) continue;
    if (flags & 1) throw fail('password');
    if (pos + 30 > buf.length) throw fail('bad');
    const start = pos + 30 + buf.readUInt16LE(pos + 26) + buf.readUInt16LE(pos + 28), raw = buf.subarray(start, start + size);
    let data; try { data = how === 0 ? raw : how === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: Math.max(1, left) }) : null; } catch (e) { throw fail(e.code === 'ERR_BUFFER_TOO_LARGE' ? 'big' : 'bad'); }
    if (!data) throw fail('bad');
    if ((left -= data.length) <= 0) throw fail('big');
    out.set(name, data.toString('utf8'));
  }
  return out;
}
const chars = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const decode = (s) => s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (all, h, d, n) => { try { return h ? String.fromCodePoint(parseInt(h, 16)) : d ? String.fromCodePoint(+d) : chars[n] ?? all; } catch { return ''; } });
const strip = (xml) => decode(xml.replace(/<[^>]*>/g, ''));
const num = (n) => +(/(\d+)\.\w+$/.exec(n)?.[1] || 0), sorted = (m) => [...m].sort((a, b) => num(a[0]) - num(b[0]) || a[0].localeCompare(b[0]));

function office(buf, ext) {
  if (buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0) throw fail('password'); // Office com palavra-passe
  if (ext === 'docx') return strip([...unzip(buf, /^word\/(?:document|footnotes)\.xml$/).values()].join('\n').replace(/<w:(?:instrText|delText)[^>]*>[\s\S]*?<\/w:(?:instrText|delText)>/g, '').replace(/<w:tab\/>|<\/w:tc>/g, '\t').replace(/<w:br[^>]*>|<\/w:p>/g, '\n'));
  if (ext === 'pptx' || ext === 'ppsx') return sorted(unzip(buf, /^ppt\/slides\/slide\d+\.xml$/)).map(([, x], i) => `[${i + 1}]\n${strip(x.replace(/<\/a:p>|<a:br[^>]*>/g, '\n'))}`).join('\n');
  if (ext === 'xlsx') {
    const parts = unzip(buf, /^xl\/(?:sharedStrings|worksheets\/sheet\d+)\.xml$/), shared = [...(parts.get('xl/sharedStrings.xml') || '').matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => strip(m[1].replace(/<rPh[\s\S]*?<\/rPh>/g, '')));
    parts.delete('xl/sharedStrings.xml');
    return sorted(parts).map(([, x], i) => `[${i + 1}]\n${[...x.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map((r) => [...r[1].matchAll(/<c([^>]*)>([\s\S]*?)<\/c>/g)].map(([, a, c]) => { const v = strip(/<v>([\s\S]*?)<\/v>/.exec(c)?.[1] || /<is>([\s\S]*?)<\/is>/.exec(c)?.[1] || ''); return /t="s"/.test(a) ? shared[+v] ?? '' : v; }).join('\t')).join('\n')}`).join('\n');
  }
  if (ext === 'epub') return sorted(unzip(buf, /\.x?html?$/i)).map(([, x]) => strip(x.replace(/<(script|style|head)[\s\S]*?<\/\1>/gi, '').replace(/<\/(?:p|div|h\d|li)>|<br[^>]*>/gi, '\n'))).join('\n');
  return strip([...unzip(buf, /^content\.xml$/).values()].join('').replace(/<\/table:table-cell>|<text:tab\/>/g, '\t').replace(/<\/(?:text:p|text:h|table:table-row)>|<text:line-break\/>/g, '\n').replace(/<text:s\/>/g, ' '));
}
function plain(buf, ext) {
  let s = buf[0] === 0xff && buf[1] === 0xfe ? buf.toString('utf16le', 2) : null;
  if (s === null) try { s = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch { s = new TextDecoder('windows-1252').decode(buf); }
  if (ext === 'rtf') s = s.replace(/\{\\(?:\*|fonttbl|colortbl|stylesheet|info|pict)(?:[^{}]|\{[^{}]*\})*\}/g, '').replace(/\\u(-?\d+)\s?\??/g, (_, n) => String.fromCharCode(+n & 0xffff)).replace(/\\'([0-9a-f]{2})/gi, (_, h) => new TextDecoder('windows-1252').decode(Uint8Array.of(parseInt(h, 16)))).replace(/\\(?:par|line)\b ?/g, '\n').replace(/\\tab\b ?/g, '\t').replace(/\\[a-z]+-?\d* ?|[{}]/gi, '');
  return s;
}
const tidy = (s) => s.replace(/\r\n?/g, '\n').replace(/[^\S\n\t]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{3,}/g, '\n\n').trim();

// pdf(caminho): { text, pages }
function createReader({ pdf }) {
  const read = async (file, ext) => {
    const { size } = await fs.promises.stat(file); if (size > (PLAIN.includes(ext) ? 20 : 150) * MB) throw fail('big');
    let r; if (ext === 'pdf') r = await pdf(file); else { const buf = await fs.promises.readFile(file); r = { text: ZIPS.includes(ext) ? office(buf, ext) : plain(buf, ext) }; }
    const text = tidy(r.text || ''); if (text.replace(/[^\p{L}\p{N}]/gu, '').length < 20) throw fail('empty');
    return { text, pages: r.pages || 0 };
  };
  read.can = (ext) => ext === 'pdf' || PLAIN.includes(ext) || ZIPS.includes(ext);
  return read;
}
module.exports = { createReader, unzip, tidy };
