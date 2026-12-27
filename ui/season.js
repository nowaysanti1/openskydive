'use strict';
// Festas do ano. São uma camada por cima: as cores e a imagem da pessoa nunca são gravadas de novo.
// Usado pela app e pelas janelas. Só depende da data local, sem internet.
// Domingo de Páscoa no calendário gregoriano (contas de Meeus), sem precisar de internet.
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451), n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}
const nearEaster = (d, add) => { const e = easter(d.getFullYear()); return new Date(e.getFullYear(), e.getMonth(), e.getDate() + add); };
// fall: o que cai no fundo. light: o que está à volta do botão. notes: o toque de ativação.
const SEASONS = {
  easter: { at: (d) => d >= nearEaster(d, -14) && d < nearEaster(d, 2), colors: { main: '#d6588f', wave: '#6f55c4', background: '#f3f8ea' }, lights: ['#f28db5', '#9b84e0', '#5fc096', '#f2b93b'], logo: 'logo-pascoa.svg', fall: 'petals', light: 'eggs', icon: 'i-egg', notes: [[1047, 0], [1319, 0.1], [1568, 0.2]], title: ['Páscoa', 'Easter'] },
  halloween: { at: (d) => d.getMonth() === 9, colors: { main: '#ff8a1f', wave: '#b48bff', background: '#1c0d2b' }, lights: ['#ff8a1f', '#b48bff', '#ff8a1f', '#8fd14f'], logo: 'logo-halloween.svg', fall: 'bats', light: 'pumpkins', icon: 'i-pumpkin', notes: [[988, 0], [784, 0.13], [740, 0.28]], title: ['Halloween', 'Halloween'] },
  christmas: { fall: 'snow', light: 'bulbs', icon: 'i-party', notes: [[1568, 0], [2093, 0.11], [1760, 0.24]], title: ['Natal', 'Christmas'], at: (d) => d.getMonth() === 11, colors: { main: '#ff5d52', wave: '#f5c451', background: '#0c2a1e' }, lights: ['#ff5d52', '#f5c451', '#5fd38a', '#fff3d6'], logo: 'logo-natal.svg' },
};
// A festa de hoje, ou null. off: a festa em que a pessoa escolheu o aspeto normal (só vale até essa festa acabar).
// forced: tema escolhido no modo deus, em qualquer data; 'auto' segue o calendário.
function partyAt(date, { season = 'auto', seasonOff = '' } = {}, forced = 'auto') {
  if (forced === 'normal') return null;
  if (Object.hasOwn(SEASONS, forced)) { const key = `god-${forced}`; return { id: forced, key, on: seasonOff !== key }; }
  if (season === 'never') return null;
  const id = Object.keys(SEASONS).find((k) => SEASONS[k].at(date));
  if (!id) return null;
  const key = `${id}-${date.getFullYear()}`;
  return { id, key, on: seasonOff !== key };
}
const withParty = (look, party) => (party?.on ? { ...look, ...SEASONS[party.id].colors } : look);
const dayOf = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function partyGreeting(date, name = '') {
  const who = name ? `, ${name}` : '';
  if (dayOf(date) === dayOf(easter(date.getFullYear()))) return { pt: `Feliz Páscoa${who}!`, en: `Happy Easter${who}!` };
  if (date.getMonth() === 9 && date.getDate() === 31) return { pt: `Feliz Halloween${who}!`, en: `Happy Halloween${who}!` };
  if (date.getMonth() !== 11) return null;
  if ([24, 25].includes(date.getDate())) return { pt: `Feliz Natal${who}!`, en: `Merry Christmas${who}!` };
  if (date.getDate() === 31) return { pt: `Boas entradas${who}!`, en: `Have a happy New Year's Eve${who}!` };
  return null;
}
// Quantos dias faltam para uma festa: at(ano) dá o dia dela.
function daysTo(date, at) {
  const day = (y, m, d) => Date.UTC(y, m, d) / 86_400_000, now = day(date.getFullYear(), date.getMonth(), date.getDate());
  const on = (y) => { const f = at(y); return day(f.getFullYear(), f.getMonth(), f.getDate()); }, here = on(date.getFullYear());
  return { n: (here >= now ? here : on(date.getFullYear() + 1)) - now, next: here < now };
}
const FEASTS = {
  natal: { at: (y) => new Date(y, 11, 25), pt: ['o Natal', 'o próximo Natal', 'Feliz Natal'], en: ['Christmas', 'Merry Christmas'] },
  pascoa: { at: easter, pt: ['a Páscoa', 'a próxima Páscoa', 'Feliz Páscoa'], en: ['Easter', 'Happy Easter'] },
  halloween: { at: (y) => new Date(y, 9, 31), pt: ['o Halloween', 'o próximo Halloween', 'Feliz Halloween'], en: ['Halloween', 'Happy Halloween'] },
};
const daysToChristmas = (date) => daysTo(date, FEASTS.natal.at).n;
const ASK_PT = /^(?:(?:ol[aá]|diz-me|sabes|olha|ent[aã]o|e)[, ]+)*(?:quantos dias|quanto(?: tempo)?|faltam quantos dias)(?: [eé] que)?(?: ainda)?(?: faltam?)?(?: ainda)? (?:para|at[eé]|pra)(?: a?[oa]|à)?(?: dia de| pr[oó]xim[oa]| domingo de)? (natal|p[aá]scoa|halloween|dia das bruxas)$/i;
const ASK_EN = /^(?:(?:hi|hey|tell me|so|and)[, ]+)*how (?:many days|long|much time)(?: is it| are there| is there)?(?: left)? (?:until|till|to|before)(?: next)? (christmas|easter|halloween)(?: day| sunday)?$/i;
// Resposta certa sem perguntar à IA, que às vezes se engana nas datas. null se a pergunta for outra.
function feastAnswer(text, date) {
  const s = String(text).replace(/[?!.…]+\s*$/, '').replace(/\s+/g, ' ').trim();
  const asked = (ASK_PT.exec(s) || ASK_EN.exec(s))?.[1].toLowerCase();
  if (!asked) return null;
  const f = /^p|^e/.test(asked) ? FEASTS.pascoa : /^h|^d/.test(asked) ? FEASTS.halloween : FEASTS.natal, { n, next } = daysTo(date, f.at);
  if (n === 0) return { pt: `É hoje! ${f.pt[2]}!`, en: `It is today! ${f.en[1]}!` };
  if (n === 1) return { pt: 'Falta 1 dia. É já amanhã!', en: 'One day. It is tomorrow!' };
  return { pt: `Faltam ${n} dias para ${f.pt[next ? 1 : 0]}.`, en: `${n} days until ${next ? 'next ' : ''}${f.en[0]}.` };
}
if (typeof module !== 'undefined') module.exports = { SEASONS, partyAt, withParty, partyGreeting, easter, daysToChristmas, feastAnswer, dayOf };
