'use strict';
// Percebe datas e horas ditas em português ou inglês, sem IA: "amanhã às 9", "todos os dias às 8", "next Monday at 3pm".
const NUM = { um: 1, uma: 1, one: 1, dois: 2, duas: 2, two: 2, três: 3, tres: 3, three: 3, quatro: 4, four: 4, cinco: 5, five: 5, seis: 6, six: 6, sete: 7, seven: 7, oito: 8, eight: 8, nove: 9, nine: 9, dez: 10, ten: 10, onze: 11, eleven: 11, doze: 12, twelve: 12, quinze: 15, fifteen: 15, vinte: 20, twenty: 20, trinta: 30, thirty: 30 };
const N = `(?:\\d{1,2}|${Object.keys(NUM).join('|')})`;
const num = (s) => (/^\d/.test(s) ? Number(s) : NUM[s.toLowerCase()]);
const MONTHS = ['janeiro|january|jan', 'fevereiro|february|feb', 'março|marco|march|mar', 'abril|april|apr', 'maio|may', 'junho|june|jun', 'julho|july|jul', 'agosto|august|aug', 'setembro|september|sep', 'outubro|october|oct', 'novembro|november|nov', 'dezembro|december|dec'];
const MONTH = MONTHS.join('|'), monthOf = (s) => MONTHS.findIndex((m) => new RegExp(`^(?:${m})$`, 'i').test(s));
const DAYS = ['domingo|sunday', 'segunda|monday', 'terça|terca|tuesday', 'quarta|wednesday', 'quinta|thursday', 'sexta|friday', 'sábado|sabado|saturday'];
const DAY = DAYS.map((d) => d.split('|').map((x) => `${x}s?`).join('|')).join('|'), dayOf = (s) => DAYS.findIndex((d) => new RegExp(`^(?:${d})s?$`, 'i').test(s));
const E = '(?![\\p{L}\\p{N}])', B = '(?<![\\p{L}\\p{N}])';
const rx = (s) => new RegExp(`${B}(?:${s})${E}`, 'iu');
const at = (d, add, h = 0, mi = 0) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + add, h, mi);
const real = (y, m, d) => { const x = new Date(y, m, d); return x.getMonth() === m && x.getDate() === d ? x : null; };

const PERIOD = '(?:\\s+(da manhã|da manha|da tarde|da noite|da madrugada|in the morning|in the afternoon|in the evening|at night)|\\s*(a\\.?m\\.?|p\\.?m\\.?))';
const CLOCK = [
  rx(`(?:(?:às|pelas|para as|à|at)\\s+)(${N})(?:\\s*(?::|h|\\.)\\s*(\\d{2})|\\s*h(?:oras?)?\\b|\\s*o'?clock)?(?:\\s+e\\s+(meia|um quarto|${N})(?:\\s+minutos)?)?${PERIOD}?`),
  rx(`(\\d{1,2})\\s*(?::|h)\\s*(\\d{2})()${PERIOD}?`),
  rx(`(\\d{1,2})()()\\s*()(a\\.?m\\.?|p\\.?m\\.?)`),
  rx('(\\d{1,2})h()()()()'),
  rx(`as\\s+(${N})()(?:\\s+e\\s+(meia|um quarto|${N}))?${PERIOD}?`),
  new RegExp(`${B}(?:a|for|by)\\s+(${N})()()()()\\s*$`, 'iu'), // "for 2 people" não é uma hora
];

// Devolve { at, repeat, rest } ou { rest, day } se faltar a hora, ou null se não houver aqui nenhuma data.
function parseWhen(text, now = new Date(), { morning = false } = {}) {
  let s = ` ${String(text).replace(/\s+/g, ' ')} `, repeat = 'none', base = null, wide = false, h = null, mi = 0, period = '', m;
  const take = (re) => { m = re.exec(s); if (m) s = `${s.slice(0, m.index)} ${s.slice(m.index + m[0].length)}`; return m; };
  // Repetir
  if (take(rx('(?:todos os |nos )?dias úteis|de segunda a sexta(?:-feira)?|(?:every|on) weekdays?|monday (?:to|through) friday'))) repeat = 'weekdays';
  else if (take(rx(`(?:todos os meses|every month|monthly)(?:,?\\s+(?:no dia|a|ao dia|on the)\\s+(\\d{1,2})(?:st|nd|rd|th)?)?`)) || take(rx('(?:no )?dia (\\d{1,2}) de (?:cada|todos os) m(?:ês|es|eses)'))) { repeat = 'monthly'; if (m[1]) { const d = Number(m[1]); if (d < 1 || d > 31) return null; base = { dom: d }; } }
  else if (take(rx(`(?:todas as|todos os|every|cada)\\s+(${DAY})(?:-feiras?)?`))) { repeat = 'weekly'; base = { day: dayOf(m[1]) }; }
  else if (take(rx('todas as semanas|every week|weekly'))) repeat = 'weekly';
  else if (take(rx('todos os dias|diariamente|todas as (manhãs|manhas|tardes|noites)|every day|daily|every (morning|afternoon|evening|night)'))) { repeat = 'daily'; const p = (m[1] || m[2] || '').toLowerCase(); period = /^(manh|morn)/.test(p) ? 'am' : p ? 'pm' : ''; }
  // Dia
  if (take(rx('depois de amanhã|depois de amanha|(?:the )?day after tomorrow'))) base = { add: 2 };
  else if (take(rx('amanhã|amanha|tomorrow'))) base = { add: 1 };
  else if (take(rx('esta noite|hoje à noite|hoje a noite|tonight'))) { base = { add: 0 }; period = 'pm'; }
  else if (take(rx('hoje|today'))) base = { add: 0 };
  else if (take(rx(`(?:daqui a|dentro de|in)\\s+(${N})\\s+(dias?|days?|semanas?|weeks?)`))) base = { add: num(m[1]) * (/^[sw]/i.test(m[2]) ? 7 : 1) };
  else if (take(rx(`(?:no\\s+|em\\s+)?(?:dia\\s+)?(\\d{1,2})\\s+(?:de\\s+|of\\s+)?(${MONTH})(?:\\s+(?:de\\s+)?(\\d{4}))?`)) || take(rx(`(?:on\\s+)?(?:the\\s+)?(\\d{1,2})(?:st|nd|rd|th)\\s+of\\s+(${MONTH})(?:\\s+(\\d{4}))?`))) base = { d: Number(m[1]), m: monthOf(m[2]), y: m[3] && Number(m[3]) };
  else if (take(rx(`(?:on\\s+)?(${MONTH})\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s+(\\d{4}))?`))) base = { d: Number(m[2]), m: monthOf(m[1]), y: m[3] && Number(m[3]) };
  else if (take(rx('(?:no\\s+|em\\s+)?(?:dia\\s+)?(\\d{1,2})/(\\d{1,2})(?:/(\\d{4}))?'))) base = { d: Number(m[1]), m: Number(m[2]) - 1, y: m[3] && Number(m[3]) };
  else if (take(rx('(?:no )?dia (\\d{1,2})'))) base = { dom: Number(m[1]) };
  else if (!base && take(rx(`(?:na |no |em |on |next |this )?(?:próxima |proxima |próximo |proximo )?(${DAY})(?:-feira)?(?: que vem)?`))) base = { day: dayOf(m[1]) };
  // Hora
  if (take(rx('(?:ao |às |as |at )?(?:meio[- ]dia|noon|midday)(?: e (meia))?'))) { h = 12; mi = m[1] ? 30 : 0; period = ''; }
  else if (take(rx('(?:à |a |at )?(?:meia[- ]noite|midnight)'))) { h = 0; period = 'midnight'; }
  else if (CLOCK.some(take)) {
    h = num(m[1]);
    if (m[2]) mi = Number(m[2]); else if (m[3]) mi = /^meia$/i.test(m[3]) ? 30 : /quarto/i.test(m[3]) ? 15 : num(m[3]);
    const p = (m[4] || m[5] || '').toLowerCase().replace(/\./g, '');
    if (p) period = /manh|madrug|morning|^am$/.test(p) ? 'am' : 'pm';
    if (h > 23 || mi > 59) return null;
    if (period === 'pm' && h < 12) h += 12; else if (period === 'am' && h === 12) h = 0; else if (!period && h >= 1 && h <= 12 && !m[2]?.match(/^\d\d$/)) wide = true;
  }
  if (take(rx('de manhã|de manha|in the morning'))) { period = 'am'; wide = false; } else if (take(rx('à tarde|de tarde|à noite|in the afternoon|in the evening'))) { if (h !== null && h < 12) h += 12; wide = false; }
  const rest = s.replace(/\s+/g, ' ').trim().replace(/^[\s,.:;-]+|[\s,.:;!?-]+$/g, '').replace(/^(?:(?:para|de|que|to|that|about|e|and)\s+)+/i, '').replace(/(?:(?:^|[\s,]+)(?:às|as|at|on|for|by|em|no|na|para|de))+$/i, '').trim();
  if (h === null) return base || repeat !== 'none' ? { rest, day: true } : null;
  // Das 1 às 6 sem mais nada, é quase sempre da tarde; um despertador é sempre de manhã.
  if (wide && !morning && h <= 6) { h += 12; wide = false; }
  let due;
  if (!base) {
    const day = (add, hour) => at(now, add, hour, mi);
    due = day(0, h);
    if (wide && !morning && repeat === 'none' && due <= now && h < 12 && day(0, h + 12) > now) due = day(0, h + 12);
    if (due <= now) due = day(1, h);
    if (period === 'midnight' && due <= now) due = day(1, 0);
  } else if (base.add !== undefined) {
    due = at(now, base.add, h, mi);
    if (period === 'midnight' && base.add === 0) due = at(now, 1, 0, 0);
    if (base.add === 0 && wide && due <= now && h < 12) due = at(now, 0, h + 12, mi);
  } else if (base.day !== undefined) {
    let add = (base.day - now.getDay() + 7) % 7; due = at(now, add, h, mi);
    if (due <= now) due = at(now, add + 7, h, mi);
  } else if (base.dom !== undefined) {
    for (let i = 0; i < 14 && !due; i++) { const d = real(now.getFullYear(), now.getMonth() + i > 11 ? (now.getMonth() + i) % 12 : now.getMonth() + i, base.dom); const x = d && new Date(now.getFullYear() + Math.floor((now.getMonth() + i) / 12), (now.getMonth() + i) % 12, base.dom, h, mi); if (x && x > now && x.getDate() === base.dom) due = x; }
    if (!due) return null;
  } else {
    const y = base.y || now.getFullYear(); if (!real(y, base.m, base.d)) return null;
    due = new Date(y, base.m, base.d, h, mi);
    if (!base.y && due <= now) due = new Date(y + 1, base.m, base.d, h, mi);
  }
  if (repeat === 'weekdays') while ([0, 6].includes(due.getDay()) || due <= now) due = at(due, 1, h, mi);
  return { at: due, repeat, rest };
}

const REPEATS = ['none', 'daily', 'weekdays', 'weekly', 'monthly'];
// A próxima vez depois de "after", sempre à mesma hora do relógio, mesmo quando muda a hora de verão.
function nextTime(due, repeat, after, dom = new Date(due).getDate()) {
  const first = new Date(due), h = first.getHours(), mi = first.getMinutes();
  let d = first;
  for (let i = 1; d.getTime() <= after && i < 40000; i++) {
    if (repeat === 'monthly') { const y = first.getFullYear(), m = first.getMonth() + i; d = new Date(y, m, Math.min(dom, new Date(y, m + 1, 0).getDate()), h, mi); }
    else { d = at(first, i * (repeat === 'weekly' ? 7 : 1), h, mi); if (repeat === 'weekdays' && [0, 6].includes(d.getDay())) d = first; }
  }
  return d.getTime();
}
const clock = (d) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function sayWhen(due, repeat, en, now = new Date()) {
  const d = new Date(due), loc = en ? 'en-GB' : 'pt-PT', wd = d.toLocaleDateString(loc, { weekday: 'long' }), join = d.getHours() === 1 && !en ? 'à' : en ? 'at' : 'às', time = `${join} ${clock(d)}`;
  if (repeat === 'daily') return `${en ? 'every day' : 'todos os dias'} ${time}`;
  if (repeat === 'weekdays') return `${en ? 'on weekdays' : 'nos dias úteis'} ${time}`;
  if (repeat === 'weekly') return en ? `every ${wd} ${time}` : `${/^(sábado|domingo)/.test(wd) ? 'todos os' : 'todas as'} ${wd.replace('-feira', 's-feiras').replace(/^(sábado|domingo)$/, '$1s')} ${time}`;
  if (repeat === 'monthly') return en ? `every month on day ${d.getDate()} ${time}` : `todos os meses no dia ${d.getDate()} ${time}`;
  const days = Math.round((at(d, 0) - at(now, 0)) / 86_400_000);
  if (days === 0) return `${en ? 'today' : 'hoje'} ${time}`;
  if (days === 1) return `${en ? 'tomorrow' : 'amanhã'} ${time}`;
  return `${en ? 'on ' : ''}${d.toLocaleDateString(loc, { weekday: 'long', day: 'numeric', month: 'long', ...(d.getFullYear() !== now.getFullYear() ? { year: 'numeric' } : {}) })} ${time}`;
}
module.exports = { parseWhen, nextTime, sayWhen, REPEATS };
