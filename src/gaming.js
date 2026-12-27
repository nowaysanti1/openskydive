'use strict';
// Modo Gaming: enquanto se joga, a app larga o que pesa e fica discreta. É tudo temporário: nada disto se guarda, por isso, mesmo que feche a meio, ao abrir está como estava.
const os = require('node:os');
const { WINDOWS } = require('./pcstatus');
const { norm } = require('./text');
const MB = 1048576;
const gamingDefinitions = [{ name: 'gaming_mode', description: 'Turn gaming mode on or off, only when the user asks. It frees memory, hides the floating indicator and listens only by shortcut while they play.',
  parameters: { type: 'object', properties: { on: { type: 'boolean' } }, required: ['on'], additionalProperties: false } }];

// Nunca se propõe fechar: antivírus, proteção contra batota e lojas de jogos (fechá-las pode fechar o jogo).
const GUARDS = /^(easyanticheat.*|eaanticheat.*|beservice.*|bedaisy|battleye.*|vgc|vgtray|vgk|faceit.*|esea.*|gameguard.*|gamemon.*|xigncode.*|xhunter.*|mhyprot.*|pnkbstr.*|ricochet.*|equ8.*|nprotect.*|msmpeng|nissrv|mpdefendercoreservice|securityhealth.*|smartscreen|avast.*|avg.*|avp.*|kavtray|mcshield|mcafee.*|mfe.*|bdagent|bdservicehost|bdntwrk|vsserv|ekrn|egui.*|nortonsecurity|norton.*|nsservice|mbam.*|malwarebytes|sophos.*|savservice|pccntmon|ntrtscan|coreserviceshell|panda.*|psanhost|fsav.*|fshoster.*|zlclient|cis|cistray|csfalcon.*|sentinel.*)$/i;
const LAUNCHERS = /^(steam|steamwebhelper|steamservice|epicgameslauncher|epicwebhelper|riotclient.*|leagueclient.*|battle\.net|agent|eadesktop|eabackgroundservice|origin.*|upc|ubisoft.*|uplay.*|galaxyclient.*|goggalaxy.*|rockstar.*|launcher|socialclubhelper|gamingservices.*|xboxpcapp.*|xboxapp.*|gamebar.*|minecraftlauncher|roblox.*|curseforge|overwolf.*)$/i;
// Um filme ou uma apresentação em ecrã inteiro não é um jogo.
const NOT_GAMES = /^(chrome|msedge|firefox|brave|opera|opera_gx|vivaldi|iexplore|vlc|mpc-hc.*|mpc-be.*|mpv|potplayer.*|wmplayer|video\.ui|microsoft\.media\.player|spotify|netflix|powerpnt|winword|excel|acrord32|acrobat|photos.*|microsoft\.photos|mstsc|vmconnect|vmware.*|virtualbox.*|teams|ms-teams|zoom|discord|obs64|obs32|code|devenv|explorer|lockapp|logonui|applicationframehost|openskydive|electron)$/i;
const FOLDERS = /\\(steamapps\\common|epic games|riot games|gog galaxy\\games|gog games|ubisoft game launcher\\games|ea games|origin games|battle\.net\\games|xboxgames|roblox\\versions|minecraft( launcher)?|rockstar games|games|jogos)\\/i;
const exeName = (p) => String(p || '').split('\\').pop().replace(/\.exe$/i, '');
const inGames = (p, known = []) => FOLDERS.test(p) || known.some((k) => k.toLowerCase() === String(p).toLowerCase());
const isGame = (f, known = []) => { const n = exeName(f.path); return !!(f.full && n && !NOT_GAMES.test(n) && !LAUNCHERS.test(n) && !WINDOWS.has(n.toLowerCase()) && !GUARDS.test(n) && (f.exclusive || inGames(f.path, known))); };

// Programas pesados que se podem fechar sem estragar nada: têm janela, não são do Windows, nem antivírus, nem o jogo.
function heavyApps(apps, windows, { known = [], game = '' } = {}) {
  const out = [];
  for (const a of apps) {
    const n = a.name.toLowerCase(), wins = windows.filter((w) => w.process.toLowerCase() === n);
    if (a.memory < 150 * MB || !wins.length || WINDOWS.has(n) || GUARDS.test(n) || LAUNCHERS.test(n) || /^(openskydive|electron)$/.test(n) || n === game.toLowerCase() || wins.some((w) => inGames(w.path, known))) continue;
    out.push({ name: a.name, label: a.label && a.label.length <= 40 ? a.label : a.name, memory: a.memory });
  }
  return out.sort((a, b) => b.memory - a.memory).slice(0, 6);
}

// Duas leituras com um intervalo: memória no fim e quanto do processador inteiro se gastou no meio.
async function measure(read, wait, cores = os.cpus().length, clock = () => performance.now()) {
  const a = await read(), t = clock(); await wait(); const b = await read(), span = (clock() - t) * cores;
  let used = 0; for (const [id, ms] of Object.entries(b.times)) if (id in a.times) used += Math.max(0, ms - a.times[id]);
  return { memory: b.memory, cpu: Math.round((1000 * used) / span) / 10, ids: Object.keys(b.times).map(Number) };
}
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

class Gaming {
  // free(): larga o que pesa e devolve como o voltar a pôr. usage(): { memory, cpu, ids }. front(): janela à frente. idle(): espera que a conversa acabe.
  constructor({ free, usage, front, known, idle, changed, auto, priority = os, running = alive, settle = 4000, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
    Object.assign(this, { free, usage, front, known, idle, changed, auto, priority, running, settle, sleep });
    this.on = false; this.why = ''; this.game = null; this.before = this.after = null; this.left = 0; this.job = Promise.resolve(); this.slow = new Map(); this.gen = 0;
  }
  view() { return { on: this.on, why: this.why, game: this.game?.name || '', before: this.before, after: this.after, kept: this.kept || [] }; }
  enter(why = 'manual', game = null) {
    if (this.on) return this.job;
    this.on = true; this.why = why; this.game = game; this.before = this.after = null; this.kept = []; const gen = ++this.gen; this.changed();
    return this.job = this.job.then(async () => {
      this.before = await this.usage().catch(() => null); if (gen !== this.gen) return;
      await this.idle(); if (gen !== this.gen) return;
      const r = await this.free(); this.back = r.back; this.kept = r.kept || [];
      if (gen !== this.gen) return;
      this.lower(this.before?.ids); await this.sleep(this.settle); if (gen !== this.gen) return;
      this.after = await this.usage().catch(() => null); if (gen !== this.gen) return;
      this.lower(this.after?.ids); this.changed();
    }).catch((e) => { this.failed = e.message; });
  }
  // Prioridade mais baixa para a app, para o jogo passar à frente. Guarda a de cada processo para a repor igual.
  lower(ids = []) {
    const low = os.constants.priority.PRIORITY_BELOW_NORMAL;
    for (const id of ids) if (!this.slow.has(id)) try { const was = this.priority.getPriority(id); if (was < low) { this.priority.setPriority(id, low); this.slow.set(id, was); } } catch {}
  }
  leave(closed = false) {
    if (!this.on) return this.job;
    if (this.game && !closed) this.left = this.game.pid; // saiu durante o jogo: não volta a ligar-se sozinho para este
    this.on = false; this.why = ''; this.game = null; this.gen++;
    for (const [id, was] of this.slow) try { this.priority.setPriority(id, was); } catch {}
    this.slow.clear(); this.changed();
    return this.job = this.job.then(async () => { const b = this.back; this.back = null; if (this.on) return void (this.back = b); await b?.(); }).catch((e) => { this.failed = e.message; });
  }
  // De poucos em poucos segundos: liga com um jogo em ecrã inteiro, desliga quando ele fecha.
  async tick() {
    if (this.looking) return; this.looking = true;
    try {
      if (this.on) { if (this.why === 'auto' && this.game && !this.running(this.game.pid)) this.leave(true); return; }
      if (!this.auto()) return;
      if (this.left && !this.running(this.left)) this.left = 0;
      const f = await this.front(); if (!f?.full || f.pid === this.left) { this.seen = 0; return; }
      if (!isGame(f, await this.known())) { this.seen = 0; return; }
      if (this.seen !== f.pid) { this.seen = f.pid; return; } // tem de lá estar duas vezes seguidas: um ecrã de abertura não conta
      if (!this.on && this.auto()) this.enter('auto', { pid: f.pid, name: exeName(f.path) });
    } catch {} finally { this.looking = false; }
  }
}

const NAME = '(?:o |a |the |my )?(?:modo |mode )?(?:de |do )?(?:gaming|jogo|jogar|game|gamer)(?: mode)?';
const ON = new RegExp(`^(?:liga|ligar|ativa|ativar|activa|poe|mete|entra(?: em| no)?|comeca|inicia|quero|turn on|switch on|enable|start|enter|activate)(?: em| no)? ${NAME}$|^(?:modo (?:gaming|jogo|gamer)|gaming mode|game mode)(?: on| ligado)?$|^(?:turn|switch) ${NAME} on$|^vou jogar(?: agora)?$`);
const OFF = new RegExp(`^(?:desliga|desligar|desativa|desativar|tira|sai|sair|para|termina|acaba|turn off|switch off|disable|stop|leave|exit|end)(?: d?o| de| com o)? ${NAME}$|^(?:modo (?:gaming|jogo|gamer)|gaming mode|game mode) (?:off|desligado)$|^(?:turn|switch) ${NAME} off$|^(?:ja acabei|parei|acabei) de jogar$`);
function gamingOrder(text) { const n = norm(text).replace(/\s+/g, ' ').trim(); return OFF.test(n) ? { name: 'gaming_mode', input: { on: false } } : ON.test(n) && /modo|mode|gaming|jogar/.test(n) ? { name: 'gaming_mode', input: { on: true } } : null; }
// Durante um jogo não se usam teclas nem rato, nem se tapa o ecrã.
const HANDS = new Set(['click', 'type_text', 'press_key', 'scroll', 'move_mouse', 'show_numbers', 'media_control']);
module.exports = { Gaming, measure, gamingDefinitions, gamingOrder, isGame, heavyApps, HANDS, exeName, GUARDS, LAUNCHERS };
