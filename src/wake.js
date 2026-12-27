'use strict';
const PHRASES = { jarvis: 'Hey Jarvis', skydive: 'Hey Skydive', openskydive: 'Hey OpenSkydive' };

// A frase que está ativa, ou null quando a app ouve sempre.
function activePhrase({ wakeMode, wakeWord, wakeCustom }) {
  if (wakeMode !== 'wake') return null;
  return PHRASES[wakeWord] || wakeCustom || PHRASES.openskydive;
}

const plain = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
// Aproxima letras que soam ao mesmo em português e inglês.
const sound = (s) => plain(s).replace(/[^a-z0-9]/g, '').replace(/^h/, '').replace(/ph/g, 'f').replace(/qu|q|c(?![ei])/g, 'k')
  .replace(/y/g, 'i').replace(/w/g, 'u').replace(/[aei]i/g, 'i').replace(/dj|g(?=[ei])/g, 'j').replace(/(.)\1+/g, '$1').replace(/e$/, '');

function distance(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
    row = next;
  }
  return row[b.length];
}

// Tira a frase de ativação do início do texto. null = não a encontrou.
// Só o nome, sem mais nada, mesmo com uma letra trocada: "Javis."
function onlyName(text, phrase) {
  const heard = sound(text); if (!heard || (text.match(/[\p{L}\p{N}']+/gu) || []).length > 3) return false;
  return [phrase, phrase.replace(/^(?:hey|ei|ola|hi|ok)\s+/i, '')].some((p) => { const t = sound(p); return t.length >= 5 && distance(heard, t) / Math.max(t.length, heard.length) <= 0.25; });
}
function stripWake(text, phrase) {
  const words = [...text.matchAll(/[\p{L}\p{N}']+/gu)];
  const target = sound(phrase);
  let best = null;
  for (let start = 0; start < Math.min(3, words.length); start++) {
    for (let n = 1; n <= phrase.split(/\s+/).length + 3 && start + n <= words.length; n++) {
      const heard = sound(words.slice(start, start + n).map((w) => w[0]).join(''));
      const score = distance(heard, target) / Math.max(target.length, heard.length);
      const last = words[start + n - 1];
      if (score <= 0.4 && (!best || score < best.score)) best = { score, end: last.index + last[0].length };
    }
  }
  return best ? text.slice(best.end).replace(/^[\s,.!?;:…-]+/, '') : null;
}

function cleanPhrase(raw) {
  const s = String(raw || '').replace(/[^\p{L}\p{N}' -]/gu, ' ').replace(/\s+/g, ' ').trim().slice(0, 40);
  return plain(s).replace(/[^a-z0-9]/g, '').length >= 5 ? s : null;
}
// "hey skydive" dito em voz alta -> uma das frases da lista, ou uma personalizada.
function matchPhrase(raw) {
  const phrase = cleanPhrase(raw);
  if (!phrase) return null;
  const target = sound(phrase.replace(/^(hey|hei|ei|ey|olá|ola)\s+/i, ''));
  const word = Object.keys(PHRASES).find((k) => { const s = sound(k); return distance(s, target) <= (s.length > 8 ? 2 : 1); });
  return word ? { word, phrase: PHRASES[word] } : { word: 'custom', phrase };
}
module.exports = { matchPhrase, PHRASES, activePhrase, stripWake, onlyName, cleanPhrase };
