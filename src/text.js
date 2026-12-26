'use strict';
const PT = new Set('o a os as um uma de do da dos das em no na nos nas que e é não sim para por com se me te eu tu ele ela está estás são foi ser ter tem tenho mais muito como mas ou já também isto isso aqui agora hoje qual quais quando onde quem porque olá obrigado obrigada bom dia boa vou vai pode posso queres podes aberto pronto feito claro procura abre horas'.split(' '));
const EN = new Set('the a an of in on at to and is are was were be have has i you he she it we they this that these those for with not yes my your what which when where who why how do does did can could will would here now today hello hi thanks please open opened done sure okay it\'s i\'m there from'.split(' '));

function detectLang(text, fallback = 'pt') {
  let pt = (text.match(/[ãõçáàâéêíóôú]/gi) || []).length * 1.5, en = 0;
  for (const w of text.toLowerCase().match(/[\p{L}']+/gu) || []) {
    if (PT.has(w)) pt++;
    if (EN.has(w)) en++;
  }
  return pt === en ? fallback : pt > en ? 'pt' : 'en';
}

// Remove o que não se deve ler em voz alta: ligações, markdown e listas.
function forSpeech(text) {
  return text
    .replace(/\(?\[[^\]]*\]\(https?:[^)]*\)\)?/g, '')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_#`>|]+/g, '')
    .replace(/^\s*[-•]\s+/gm, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// Junta o texto que chega aos bocados e devolve frases completas.
class SentenceSplitter {
  constructor() { this.buf = ''; }
  push(delta) {
    this.buf += delta;
    const out = [];
    const re = /[.!?…:]+["”»)]*\s+|\n+/g;
    let start = 0, m;
    while ((m = re.exec(this.buf))) {
      const end = m.index + m[0].length;
      const piece = this.buf.slice(start, end);
      const abbreviation = /(^|\s)(Dr|Dra|Sr|Sra|Mr|Mrs|Ms|St|Prof|n|nº|etc|\d+)\.\s+$/i.test(piece);
      if (abbreviation || piece.trim().length < 12) continue;
      out.push(piece.trim());
      start = end;
    }
    this.buf = this.buf.slice(start);
    return out;
  }
  flush() { const t = this.buf.trim(); this.buf = ''; return t ? [t] : []; }
}

// O Whisper inventa etiquetas como "[Música]" quando só há ruído.
const isNoise = (text) => !/[\p{L}\p{N}]/u.test(text.replace(/[\[(*♪][^\])*♪]*[\])*♪]/g, ''));

function encodeWav(pcm, rate = 16000) {
  const buf = Buffer.alloc(44 + pcm.length * 2);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + pcm.length * 2, 4); buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24); buf.writeUInt32LE(rate * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write('data', 36); buf.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i++) buf.writeInt16LE(Math.round(Math.max(-1, Math.min(1, pcm[i])) * 32767), 44 + i * 2);
  return buf;
}
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9+]+/g, ' ').trim();
// "para", "stop": interrompe tudo, sem passar pela IA.
const isStop = (text) => /^(?:nao )?(?:para|para la|para ja|para agora|para tudo|para com isso|stop|stop it|stop now|chega|cancela|cancel|quieto|freeze)$/.test(norm(text));
module.exports = { norm, isStop, detectLang, forSpeech, SentenceSplitter, isNoise, encodeWav };
