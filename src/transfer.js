'use strict';
// Levar os dados para outro PC, num ficheiro fechado com uma palavra-passe. O que vem de um ficheiro é sempre tratado como desconhecido: só entra o que se reconhece, dentro dos limites.
const crypto = require('node:crypto'), zlib = require('node:zlib');
const { seal, open, derive, sane, KDF } = require('./vault'), { REPEATS } = require('./when');
const MAGIC = 'OPENSKYDIVE', LIMIT = 60 * 2 ** 20, fail = (code) => Object.assign(new Error(code), { code });
async function pack(data, password, kdf = KDF) {
  const salt = crypto.randomBytes(16), head = { app: MAGIC, v: 1, N: kdf.N, r: kdf.r, p: kdf.p, salt: salt.toString('base64') }, line = JSON.stringify(head), key = await derive(password, salt, kdf);
  return Buffer.concat([Buffer.from(`${line}\n`), seal(key, zlib.gzipSync(JSON.stringify(data)), line)]);
}
async function unpack(buf, password) {
  if (!Buffer.isBuffer(buf) || buf.length > LIMIT) throw fail('big'); const end = buf.subarray(0, 600).indexOf(10); if (end < 0) throw fail('notours');
  let h; const line = buf.toString('utf8', 0, end); try { h = JSON.parse(line); } catch { throw fail('notours'); }
  if (h?.app !== MAGIC) throw fail('notours'); if (h.v !== 1) throw fail('newer'); const salt = Buffer.from(String(h.salt || ''), 'base64'); if (!sane(h) || salt.length !== 16) throw fail('bad');
  let raw; try { raw = open(await derive(String(password || ''), salt, h), buf.subarray(end + 1), line); } catch { throw fail('wrong'); } // palavra-passe errada ou ficheiro mexido: não se distinguem
  try { return cleanImport(JSON.parse(zlib.gunzipSync(raw, { maxOutputLength: 4 * LIMIT }).toString('utf8'))); } catch (e) { throw e.code && e.code !== 'ERR_BUFFER_TOO_LARGE' && !/^Z_/.test(e.code) ? e : fail('bad'); }
}
const isObj = (x) => !!x && typeof x === 'object' && !Array.isArray(x), str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : ''), arr = (x, n) => (Array.isArray(x) ? x.slice(0, n) : []), id16 = (x) => (/^[0-9a-f]{16}$/.test(x) ? x : crypto.randomBytes(8).toString('hex')), idAny = (x) => (/^[a-z0-9]{1,40}$/.test(x) ? x : crypto.randomBytes(8).toString('hex'));
// Só estas definições passam de um PC para outro, e só com valores do tipo certo. Das permissões só entram as que apertam: “automático” volta a ser a pessoa a escolher.
const SETTINGS = { language: ['auto', 'pt', 'en'], voice: ['auto', 'windows'], hearing: ['auto', 'local'], localSize: ['accurate', 'fast'], wakeMode: ['wake', 'always'], wakeWord: ['jarvis', 'skydive', 'openskydive', 'custom'], wakeLevel: ['low', 'normal', 'high'], overlay: 'boolean', season: ['auto', 'never'], seasonSnow: 'boolean', seasonSounds: 'boolean', speed: [0.7, 1.6], volume: [0, 100], micLevel: ['low', 'normal', 'high'], noise: ['off', 'normal', 'strong'], gameListen: ['shortcut', 'normal'], saveChats: 'boolean', callQuiet: 'boolean', wakeCustom: 60 };
function cleanSettings(s) {
  const out = {}; if (!isObj(s)) return out;
  for (const [k, rule] of Object.entries(SETTINGS)) { if (!Object.hasOwn(s, k)) continue; const v = s[k]; if (rule === 'boolean' ? typeof v === 'boolean' : typeof rule === 'number' ? typeof v === 'string' && v.length <= rule && /^[\p{L}\p{N} ]*$/u.test(v) : typeof rule[0] === 'number' ? Number.isFinite(v) && v >= rule[0] && v <= rule[1] : rule.includes(v)) out[k] = v; }
  if (isObj(s.permissions)) out.permissions = Object.fromEntries(Object.entries(s.permissions).filter(([k, v]) => /^[a-z]{2,12}$/.test(k) && ['ask', 'never'].includes(v)));
  if (isObj(s.plugins)) out.plugins = Object.fromEntries(Object.entries(s.plugins).filter(([k, v]) => /^[a-z]{2,12}$/.test(k) && v === false));
  return out;
}
function cleanImport(d) {
  if (!isObj(d)) throw fail('bad');
  const out = { settings: cleanSettings(d.settings) };
  if (isObj(d.memory)) out.memory = { name: str(d.memory.name, 40), say: str(d.memory.say, 40), facts: arr(d.memory.facts, 50).map((f) => str(f, 200).replace(/\s+/g, ' ').trim()).filter(Boolean) };
  out.notes = arr(d.notes, 500).filter(isObj).map((n) => ({ id: idAny(n.id), text: str(n.text, 2000), at: Number.isFinite(n.at) ? n.at : 0 })).filter((n) => n.text);
  out.reminders = arr(d.reminders, 200).filter((r) => isObj(r) && Number.isFinite(r.due) && REPEATS.includes(r.repeat)).map((r) => ({ id: idAny(r.id), due: r.due, repeat: r.repeat, alarm: r.alarm === true, dom: Number.isInteger(r.dom) && r.dom > 0 && r.dom < 32 ? r.dom : new Date(r.due).getDate(), label: str(r.label, 200) }));
  out.chats = arr(d.chats, 200).filter(isObj).map((c) => ({ id: id16(c.id), title: str(c.title, 80), at: Number.isFinite(c.at) ? c.at : 0, lines: arr(c.lines, 600).filter((l) => isObj(l) && ['user', 'assistant', 'action'].includes(l.kind)).map((l) => (l.kind === 'action' ? { kind: 'action', name: /^[a-z_]{2,40}$/.test(l.name) ? l.name : 'open_app', label: str(l.label, 200) } : { kind: l.kind, text: str(l.text, 20_000), ...(typeof l.by === 'string' && /^[a-z]{2,12}$/.test(l.by) ? { by: l.by } : {}) })) })).filter((c) => c.lines.length);
  if (isObj(d.keys)) out.keys = Object.fromEntries(Object.entries(d.keys).filter(([k, v]) => ['groq', 'claude', 'claudecode', 'gemini', 'grok', 'openai'].includes(k) && typeof v === 'string' && /^[\x21-\x7e]{8,400}$/.test(v)));
  out.voices = arr(d.voices, 5).filter((v) => isObj(v) && [v.long, v.short].every((l) => Array.isArray(l) && l.length > 0 && l.length <= 16 && l.every((x) => Array.isArray(x) && x.length === 256 && x.every(Number.isFinite)))).map((v, i) => ({ id: i + 1, name: str(v.name, 30), agreed: /^\d{4}-\d\d-\d\d$/.test(v.agreed) ? v.agreed : '', long: v.long, short: v.short })).filter((v) => v.name);
  // Plugins de fora são programas de outras pessoas: chegam só os nomes, para se saber quais voltar a juntar à mão.
  out.mcp = arr(d.mcp, 20).map((n) => str(n, 40)).filter(Boolean);
  return out;
}
// Junta ao que já cá está, sem apagar nem substituir conversas, notas ou nomes.
function merge(d, { config, memory, chats, plugins, known, cleanPhrase = (x) => x }, pick = {}) {
  const n = { chats: 0, notes: 0, reminders: 0, facts: 0, keys: 0, voices: 0 };
  if (d.memory) { for (const f of d.memory.facts) { const was = memory.facts.length; if (memory.facts.length < 50 && memory.add(f) && memory.facts.length > was) n.facts++; } if (!memory.name && d.memory.name && memory.setName(d.memory.name, true)) memory.setSay(d.memory.say); }
  for (const c of d.chats) if (!chats.get(c.id) && chats.all.size < 200) { chats.all.set(c.id, c); chats.save(c); n.chats++; }
  Object.assign(n, plugins.take({ notes: d.notes, reminders: d.reminders }));
  if (pick.settings) { const { permissions = {}, plugins: off = {}, ...s } = d.settings, rank = { auto: 0, ask: 1, never: 2 }; if (s.wakeWord === 'custom' && !cleanPhrase(s.wakeCustom || '')) delete s.wakeWord; Object.assign(config.data, s); for (const [k, v] of Object.entries(permissions)) if (k in config.data.permissions && rank[v] > rank[config.data.permissions[k]]) config.data.permissions[k] = v; for (const k of Object.keys(off)) if (k in config.data.plugins) config.data.plugins[k] = false; }
  if (pick.keys && d.keys) for (const [k, v] of Object.entries(d.keys)) if (!config.data.keys[k]) { config.data.keys[k] = config.safe.encryptString(v).toString('base64'); n.keys++; } // ficam por testar: a app só as usa depois de a pessoa carregar em Testar
  if (pick.voices) n.voices = known.take(d.voices);
  config.save(); return n;
}
module.exports = { merge, pack, unpack, cleanImport, cleanSettings, LIMIT };
