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
// O Whisper escreve sempre qualquer coisa: isto é o que ele inventa quando não há palavras.
const INVENTED = /^\W*(?:you|(?:beep\W*)+|(?:boom\W*)+|thanks for watching|obrigad[oa] por assistir(?:em)?|legendas pela comunidade (?:de )?amara\.org)\W*$/i;
const isNoise = (text) => INVENTED.test(text) || !/[\p{L}\p{N}]/u.test(text.replace(/[\[(*♪][^\])*♪]*[\])*♪]/g, ''));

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
// Um “sim” ou um “não” dito por cima da resposta é da pessoa, mesmo que a app tenha acabado de dizer essa palavra.
const isYesNo = (s) => /^(?:sim|nao|claro|ok|pode ser|podes|yes|yeah|yep|no|nope|sure)(?: (?:sim|nao|por favor|obrigado|obrigada|please|thanks|podes|pode ser))?$/.test(norm(s));
// A resposta em voz alta fica antes de uma linha com ---; o resto é só para ler. push(texto) devolve [dizer, mostrar, acabou de mudar].
class ScreenSplitter {
  constructor() { this.held = ''; this.below = false; this.start = true; }
  push(text) {
    if (this.below) return ['', text, false];
    this.held += text;
    const m = /(^|\n)[ \t]*-{3,}[ \t]*\n/.exec(this.held);
    if (m && (m[1] || this.start)) { const aloud = this.held.slice(0, m.index), below = this.held.slice(m.index + m[0].length); this.held = ''; this.below = true; return [aloud, below, true]; }
    const tail = /(?:^|\n)[ \t]*-*[ \t]*$/.exec(this.held), cut = tail && (this.start || tail[0].startsWith('\n')) ? tail.index : this.held.length;
    const aloud = this.held.slice(0, cut); this.held = this.held.slice(cut); if (aloud) this.start = false;
    return [aloud, '', false];
  }
  flush() { const s = /^\s*-{3,}\s*$/.test(this.held) ? '' : this.held; this.held = ''; return s; }
}
// A IA às vezes começa por explicar o que julga ter ouvido ("a cor" likely "agora"). Isso é dela, não é resposta. Só atrasa respostas que comecem por aspas.
const Q = '["“”«»]', GUESS = new RegExp(`^\\s*${Q}[^"“”«»\\n]{1,80}${Q}\\s*(?:is |was |deve |é |era )?(?=likely|probably|presumably|should be|provavelmente|talvez|ser)(?:likely|probably|presumably|should be|provavelmente|talvez)?(?: (?:is|be|means|meant|to be|ser|é|era|seja))?\\s*(?:ser )?${Q}[^"“”«»\\n]{1,80}${Q}\\s*[.,;:]?\\s*`, 'i');
async function* noGuess(stream) {
  let held = '', open = true;
  for await (const ev of stream) {
    if (!open || typeof ev.text !== 'string') { if (open && held && !ev.by) { yield { text: held }; held = ''; open = false; } yield ev; continue; }
    held += ev.text; if (!held.trim()) continue;
    const m = GUESS.exec(held);
    if (m && m[0].length === held.length) continue; // ainda pode vir mais pontuação
    if (!m && new RegExp(`^\\s*${Q}`).test(held) && held.length < 200 && !/\n/.test(held.trim())) continue;
    open = false; yield { ...ev, text: m ? held.slice(m[0].length) : held }; held = '';
  }
  if (held) yield { text: held.replace(GUESS, '') };
}
module.exports = { noGuess, isYesNo, ScreenSplitter, norm, isStop, detectLang, forSpeech, SentenceSplitter, isNoise, encodeWav };
