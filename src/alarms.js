'use strict';
// Com a conta fechada não se consegue ler os lembretes. Por isso guarda-se ao lado, cifrado pelo Windows, só a hora de cada um: chega para tocar, sem dizer o que é.
const fs = require('node:fs'), path = require('node:path');
const { writeAtomic } = require('./atomic'), { nextTime, REPEATS } = require('./when');
const FILE = 'alarms.dat', MINUTE = 60_000;
const times = (timers, reminders) => [...timers.map((t) => ({ due: t.due, kind: 'timer', repeat: 'none' })), ...reminders.map((r) => ({ due: r.due, kind: r.alarm ? 'alarm' : 'reminder', repeat: r.repeat, dom: r.dom }))];
function writeTimes(dir, safe, timers, reminders) { if (!safe.isEncryptionAvailable()) return; const list = times(timers, reminders), f = path.join(dir, FILE); if (!list.length && !fs.existsSync(f)) return; writeAtomic(f, safe.encryptString(JSON.stringify(list))); }
const read = (f, safe) => { try { const l = JSON.parse(safe.decryptString(fs.readFileSync(f))); return Array.isArray(l) ? l : []; } catch { return []; } };
const good = (x) => x && Number.isFinite(x.due) && REPEATS.includes(x.repeat);
// dirs: as pastas das contas. root: só quando ainda não há contas, com os dados à maneira antiga.
function readTimes({ dirs, root, safe }) { const list = dirs.flatMap((d) => read(path.join(d, FILE), safe)); if (!dirs.length && root) list.push(...times(read(path.join(root, 'timers.dat'), safe).map((t) => ({ due: t?.due })), read(path.join(root, 'reminders.dat'), safe).filter(Boolean))); return list.filter(good); }
// Toca os que chegam enquanto a página de entrada está aberta. Não mexe nos dados: ao entrar, a app conta o que passou.
class Waiting {
  constructor({ list, ring, now = Date.now, every = 2000 }) { Object.assign(this, { ring, now }); const t = now(); this.list = list.filter((x) => x.due > t - MINUTE || x.repeat !== 'none').map((x) => (x.due > t - MINUTE ? x : { ...x, due: nextTime(x.due, x.repeat, t, x.dom) })); this.clock = setInterval(() => this.check(), every); this.check(); }
  check() { const t = this.now(), due = this.list.filter((x) => x.due <= t); if (!due.length) return; this.list = this.list.flatMap((x) => (x.due > t ? [x] : x.repeat === 'none' ? [] : [{ ...x, due: nextTime(x.due, x.repeat, t, x.dom) }])); const fresh = due.filter((x) => t - x.due < 2 * MINUTE); this.ring({ loud: fresh.some((x) => x.kind !== 'reminder'), reminder: due.every((x) => x.kind === 'reminder') }); }
  stop() { clearInterval(this.clock); }
}
module.exports = { writeTimes, readTimes, Waiting, FILE };
