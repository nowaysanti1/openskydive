'use strict';
const { Timers } = require('./timers');
const { norm } = require('../text');
const { nextTime, sayWhen, parseWhen, REPEATS } = require('../when');
const YEARS = 5 * 366 * 86_400_000;

// Lembretes e alarmes com dia e hora. Ficam cifrados no PC; os que passaram com a app fechada avisam ao voltar.
class Reminders extends Timers {
  constructor(dir, safeStorage, onDue, o) { super(dir, safeStorage, onDue, o, 'reminders'); }
  check() {
    const now = this.now(), due = this.list.filter((r) => r.due <= now);
    if (due.length) {
      // Guarda primeiro a próxima vez: se a app for abaixo a meio, não se repete nem se perde.
      const seen = due.map((r) => ({ ...r, last: r.repeat === 'none' ? r.due : lastTime(r, now) }));
      this.store.data = this.list.flatMap((r) => (r.due > now ? [r] : r.repeat === 'none' ? [] : [{ ...r, due: nextTime(r.due, r.repeat, now, r.dom) }]));
      this.store.save(); this.changed();
      for (const r of seen) this.onDue(r, now - r.last > 60_000);
    }
    this.arm();
  }
  add({ due, repeat = 'none', label = '', alarm = false }) {
    if (!(due > this.now()) || due - this.now() > YEARS || !REPEATS.includes(repeat)) return null;
    const r = { id: `r${this.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, due, repeat, alarm: !!alarm, dom: new Date(due).getDate(), label: String(label || '').replace(/\s+/g, ' ').trim().slice(0, 200) };
    if (this.list.length >= 200) return null;
    this.store.data = [...this.list, r];
    this.store.save(); this.changed(); this.arm();
    return r;
  }
}
// A última vez que devia ter tocado, até agora.
function lastTime(r, now) { let at = r.due; for (let i = 0; i < 4000; i++) { const n = nextTime(at, r.repeat, at, r.dom); if (n > now) break; at = n; } return at; }

function dueText(r, late, now = new Date()) {
  const say = (en) => {
    if (late) return en ? `You missed this ${r.alarm && !r.label ? 'alarm' : 'reminder'}, ${sayWhen(r.last, 'none', true, now)}${r.label ? `: ${r.label}` : ''}.` : `Passou um ${r.alarm && !r.label ? 'alarme' : 'lembrete'} que era para ${sayWhen(r.last, 'none', false, now)}${r.label ? `: ${r.label}` : ''}.`;
    return r.label ? (en ? `Reminder: ${r.label}.` : `Lembrete: ${r.label}.`) : en ? 'It is time.' : 'Está na hora.';
  };
  return { pt: say(false), en: say(true) };
}

const WHEN = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})/;
function createReminderTool({ reminders, confirmed, en }) {
  return async ({ action, text = '', when, repeat = 'none', alarm = false }) => {
    const now = new Date(reminders.now());
    if (action === 'add') {
      const m = WHEN.exec(String(when || ''));
      if (!m) return { error: true, code: 'needtime', text: 'Missing the day or the hour. Ask the user when.', say: { pt: 'Para quando? Diz-me o dia e a hora.', en: 'For when? Tell me the day and time.' } };
      const due = new Date(m[1], m[2] - 1, m[3], m[4], m[5]).getTime();
      const r = reminders.add({ due, repeat, label: text, alarm });
      if (!r) return { error: true, code: 'badwhen', text: `Not saved: that time is in the past, or too far away. Now it is ${now.toString()}.`, say: { pt: 'Essa hora já passou. Diz-me outra.', en: 'That time has passed. Tell me another one.' } };
      const say = (e) => `${alarm ? (e ? 'Alarm set' : 'Alarme marcado') : e ? "I'll remind you" : 'Vou lembrar-te'} ${sayWhen(due, repeat, e, now)}${r.label ? `: ${r.label}` : ''}.`;
      return { text: `${say(true)} It only sounds while the PC is on and OpenSkydive is open.`, label: `${sayWhen(due, repeat, en(), now)}${r.label ? `, ${r.label}` : ''}`, action: 'reminder', say: { pt: say(false), en: say(true) } };
    }
    const q = norm(String(text)), list = reminders.list.filter((r) => !q || norm(r.label).includes(q)).sort((a, b) => a.due - b.due);
    const line = (r, e) => `${sayWhen(r.due, r.repeat, e, now)}${r.label ? `, ${r.label}` : r.alarm ? (e ? ', alarm' : ', alarme') : ''}`;
    if (action === 'cancel') {
      if (!list.length) return { error: true, code: 'noreminder', text: 'No such reminder.', say: { pt: 'Não encontrei esse lembrete.', en: "I couldn't find that reminder." } };
      if (list.length > 1) return { error: true, code: 'which', text: `Several match; ask which one: ${list.slice(0, 5).map((r) => line(r, true)).join(' | ')}`, say: { pt: `Qual deles? ${list.slice(0, 5).map((r) => line(r)).join('; ')}.`, en: `Which one? ${list.slice(0, 5).map((r) => line(r, true)).join('; ')}.` } };
      if (!confirmed('reminder', list[0].id)) return { error: true, code: 'confirmdo', text: `Not deleted yet. Ask the user whether to delete this reminder: ${line(list[0], true)}. If they say yes, call this again the same way.`, say: { pt: `Apago este lembrete: ${line(list[0])}?`, en: `Delete this reminder: ${line(list[0], true)}?` } };
      reminders.cancel(list[0].id);
      return { text: 'Deleted', label: line(list[0], en()), action: 'reminder_gone', say: { pt: 'Lembrete apagado.', en: 'Reminder deleted.' } };
    }
    const say = (e) => (list.length ? `${e ? 'You have' : 'Tens'}: ${list.slice(0, 5).map((r) => line(r, e)).join('; ')}.` : e ? 'You have no reminders.' : 'Não tens lembretes.');
    return { text: say(true), say: { pt: say(false), en: say(true) } };
  };
}

/* ---------- ordens sem IA ---------- */
const local = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}T${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function add(rest, alarm, now) {
  const w = parseWhen(rest, now, { morning: alarm });
  return w?.at ? { name: 'reminder', input: { action: 'add', when: local(w.at), ...(w.rest ? { text: w.rest } : {}), ...(w.repeat !== 'none' ? { repeat: w.repeat } : {}), ...(alarm ? { alarm: true } : {}) } } : null;
}
function reminderOrder(s, now = new Date()) {
  let m;
  if (/^(?:que|quais|mostra(?:-me)?|diz(?:-me)?|lê|le|what|show(?: me)?|list|read)(?: são| os| are| meus| the| my)*\s+(?:meus |my )?(?:lembretes|alarmes|reminders|alarms)(?:\s+(?:é que )?(?:tenho|há|do i have|are there))?$/i.test(s)) return { name: 'reminder', input: { action: 'list' } };
  if ((m = /^(?:apaga|cancela|elimina|tira|delete|cancel|remove)\s+(?:o |os |the |my |meu )*(?:lembrete|alarme|reminder|alarm)(?:\s+(?:de |do |da |das |sobre |to |about |for )?(.+))?$/i.exec(s)) && (m[1] || /lembrete|reminder/i.test(s))) return { name: 'reminder', input: { action: 'cancel', ...(m[1] ? { text: m[1].trim() } : {}) } };
  if ((m = /^(?:lembra-me|recorda-me|avisa-me|remind me|(?:cria|põe|poe|marca|faz|set|create|add)\s+(?:um |a )?(?:lembrete|reminder))\s+(.+)$/i.exec(s))) return add(m[1], false, now);
  if ((m = /^(?:(?:acorda-me|desperta-me|wake me(?: up)?)|(?:(?:põe|poe|mete|marca|cria|liga|set|create)\s+)?(?:um |o |an? |the )?(?:alarme|despertador|alarm))\s+(.+)$/i.exec(s))) return add(m[1], true, now);
  return null;
}
module.exports = { Reminders, createReminderTool, reminderOrder, dueText };
