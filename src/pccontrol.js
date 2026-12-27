'use strict';
// Controlo do PC. Desligar, reiniciar e suspender perguntam sempre, e ainda dão uns segundos para cancelar.
const { norm } = require('./text');
const obj = (properties, required = []) => ({ type: 'object', properties, required, additionalProperties: false });
const pcDefinitions = [
  { name: 'set_volume', description: 'Set, raise or lower the sound volume of the PC, or of one app if the user names it. Use level for an exact value, change to go up or down, mute to silence or bring back.',
    parameters: obj({ level: { type: 'integer', description: '0 to 100' }, change: { type: 'integer', description: 'e.g. 10 or -10' }, mute: { type: 'boolean' }, app: { type: 'string', description: 'Only when the user names an app, e.g. "Spotify"' } }) },
  { name: 'brightness', description: 'Set or change the screen brightness. Some monitors do not allow it.', parameters: obj({ level: { type: 'integer', description: '0 to 100' }, change: { type: 'integer', description: 'e.g. 10 or -10' } }) },
  { name: 'take_screenshot', description: "Save a picture of the screen to the user's Pictures folder. Only when they ask. You do not see it.", parameters: obj({}) },
  { name: 'lock_pc', description: 'Lock Windows, when the user asks.', parameters: obj({}) },
  { name: 'power', description: 'Shut down, restart or suspend the PC, or cancel that. It always needs a yes: the result tells you to ask.', parameters: obj({ action: { type: 'string', enum: ['shutdown', 'restart', 'sleep', 'cancel'] } }, ['action']) },
];
const POWER = { shutdown: ['desligar o PC', 'shut down the PC'], restart: ['reiniciar o PC', 'restart the PC'], sleep: ['suspender o PC', 'put the PC to sleep'] };
const DELAY = 10;
const clamp = (v, lo, hi) => (v === undefined || v === null || v === '' || !Number.isFinite(Number(v)) ? null : Math.max(lo, Math.min(hi, Math.round(Number(v)))));

function createPcControl({ helper, confirmed, processesOf, shot, later = (fn, ms) => setTimeout(fn, ms), failed = () => {} }) {
  let countdown = null;
  const stop = () => { const was = !!countdown; clearTimeout(countdown); countdown = null; return was; };
  const impl = {
    async set_volume({ level, change, mute, app }) {
      const l = clamp(level, 0, 100), c = clamp(change, -100, 100), m = typeof mute === 'boolean' ? Number(mute) : l !== null || c > 0 ? 0 : -1;
      if (l === null && !c && m < 0) return { error: true, code: 'badvolume', text: 'Give a level from 0 to 100, a change, or mute.', say: { pt: 'Diz-me o volume, de 0 a 100.', en: 'Tell me the volume, from 0 to 100.' } };
      const values = { level: l ?? -1, change: l === null ? c || 0 : 0, mute: m };
      if (app) {
        const { label, names } = await processesOf(String(app));
        const now = names.length ? await helper.call('app-volume', { names, ...values }) : -1;
        if (now < 0) return { error: true, code: 'nosound', text: `${label} is not open, or has not played any sound yet, so it has no volume to change.`, say: { pt: `${label} não está aberto ou ainda não fez som.`, en: `${label} isn't open or hasn't made any sound yet.` } };
        return { text: `${label} volume is ${now}%${m === 1 ? ', muted' : ''}`, label: `${label}: ${m === 1 ? '0' : now}%`, say: m === 1 ? { pt: `Tirei o som a ${label}.`, en: `Muted ${label}.` } : { pt: `${label} está a ${now} por cento.`, en: `${label} is at ${now} percent.` } };
      }
      const now = await helper.call('volume', values);
      if (now < 0) return { error: true, code: 'nosound', text: 'The PC has no sound output.', say: { pt: 'O PC não tem nenhuma saída de som.', en: 'The PC has no sound output.' } };
      return { text: `Volume is ${now}%${m === 1 ? ', muted' : ''}`, label: `${m === 1 ? 0 : now}%`, say: m === 1 ? { pt: 'Tirei o som.', en: 'Muted.' } : { pt: `O volume está a ${now} por cento.`, en: `The volume is at ${now} percent.` } };
    },
    async brightness({ level, change }) {
      const l = clamp(level, 0, 100), c = clamp(change, -100, 100);
      if (l === null && !c) return { error: true, code: 'badvolume', text: 'Give a level from 0 to 100, or a change.', say: { pt: 'Diz-me o brilho, de 0 a 100.', en: 'Tell me the brightness, from 0 to 100.' } };
      const now = await helper.call('brightness', { level: l ?? -1, change: l === null ? c : 0 });
      if (now < 0) return { error: true, code: 'nobrightness', text: 'This screen does not let programs change its brightness. Tell the user to use the buttons on the monitor.', say: { pt: 'Este ecrã não deixa mudar o brilho por aqui. Usa os botões do monitor.', en: "This screen doesn't let me change its brightness. Use the buttons on the monitor." } };
      return { text: `Brightness is ${now}%`, label: `${now}%`, say: { pt: `O brilho está a ${now} por cento.`, en: `The brightness is at ${now} percent.` } };
    },
    async take_screenshot() {
      const file = await shot();
      return { text: `Saved the screenshot in the user's Pictures folder, inside OpenSkydive: ${file.split(/[\\/]/).pop()}`, label: file, say: { pt: 'Guardei a captura em Imagens, na pasta OpenSkydive.', en: 'I saved the screenshot in Pictures, in the OpenSkydive folder.' } };
    },
    async lock_pc() {
      if (!await helper.call('lock')) throw new Error('Windows did not lock');
      return { text: 'Locked', label: ' ', say: { pt: 'PC bloqueado.', en: 'PC locked.' } };
    },
    async power({ action }) {
      if (action === 'cancel') return stop() ? { text: 'Cancelled. The PC stays on.', label: ' ', action: 'power_cancel', say: { pt: 'Cancelado. O PC fica ligado.', en: 'Cancelled. The PC stays on.' } } : { error: true, code: 'nopower', text: 'Nothing to cancel.', say: { pt: 'Não havia nada para cancelar.', en: 'There was nothing to cancel.' } };
      if (!Object.hasOwn(POWER, action)) throw new Error('Unknown action');
      const [pt, en] = POWER[action];
      if (!confirmed('power', action)) return { error: true, code: 'confirmdo', phrase: pt, text: `Not done yet. Ask the user if they really want to ${en}, and to save their work first. If they say yes, call this again the same way.`, say: { pt: `Queres mesmo ${pt}? Guarda primeiro o que tens aberto.`, en: `Do you really want to ${en}? Save your work first.` } };
      stop();
      countdown = later(() => { countdown = null; helper.call('power', { action }).catch(failed); }, DELAY * 1000);
      return { text: `Going to ${en} in ${DELAY} seconds. Tell the user they can still say "cancel".`, label: ' ', action: `power_${action}`, say: { pt: `Vou ${pt} daqui a ${DELAY} segundos. Diz cancela se mudares de ideias.`, en: `I'll ${en} in ${DELAY} seconds. Say cancel if you change your mind.` } };
    },
  };
  return { impl, stop };
}

/* ---------- ordens sem IA ---------- */
const MACHINE = '(?:o |the |my |meu |este |this )*(?:pc|computador|computer|portatil|laptop|maquina|windows)';
// loose: veio de "/pc", por isso "desligar" sozinho já se percebe.
function pcOrder(text, loose = false) {
  const n = norm(text).replace(/\s*(?:por cento|percent|%)/g, '').replace(/\s+/g, ' ').trim();
  let m;
  const app = (s) => { const a = s && s.replace(/^(?:o|a|the)\s+/, '').trim(); return a && !new RegExp(`^${MACHINE}$|^(?:som|volume|musica|sound|music)$`).test(a) ? { app: a } : {}; };
  const vol = (input) => ({ name: 'set_volume', input });
  if ((m = /^(?:(?:poe|mete|muda|deixa|set|put|turn|change) )?(?:o |the )?(?:volume|som|sound)(?: (?:do|da|de|of|on) (.+?))?(?: (?:a|para|em|no|to|at))? (\d{1,3})$/.exec(n))) return vol({ level: Number(m[2]), ...app(m[1]) });
  if ((m = /^(?:(?:set|put|turn|change) )?(?:the )?(.+?)(?: s)? volume (?:to|at) (\d{1,3})$/.exec(n))) return vol({ level: Number(m[2]), ...app(m[1]) });
  if ((m = /^(aumenta|sobe|levanta|baixa|diminui|desce|raise|increase|lower|decrease|turn up|turn down) (?:o |the )?(?:volume|som|sound) (?:do|da|de|of|on|in) (.+)$/.exec(n))) { const a = app(m[2]); if (a.app) return vol({ change: /^(?:aumenta|sobe|levanta|raise|increase|turn up)/.test(m[1]) ? 10 : -10, ...a }); }
  if ((m = /^(?:tira|corta) o som (?:ao|a|do|da) (.+)$/.exec(n) || /^(?:mute|silence|silencia) (.+)$/.exec(n))) { const a = app(m[1]); if (a.app && !/^(?:it|isto|isso|tudo|everything)$/.test(a.app)) return vol({ mute: true, ...a }); }
  if ((m = /^(?:poe|devolve|volta a por) o som (?:ao|a|do|da) (.+)$/.exec(n) || /^unmute (.+)$/.exec(n))) { const a = app(m[1]); if (a.app) return vol({ mute: false, ...a }); }
  if (loose && /^(?:mudo|sem som|mute)$/.test(n)) return vol({ mute: true });
  if (loose && (m = /^(?:volume|som|sound) (?:\+|mais|up|menos|down)$/.exec(n))) return vol({ change: /[+]|mais|up/.test(n) ? 10 : -10 });
  if ((m = /^(?:(?:poe|mete|muda|deixa|set|put|turn|change) )?(?:o |the )?(?:brilho|brightness)(?: (?:do ecra|da tela|do monitor))?(?: (?:a|para|em|no|to|at))? (\d{1,3})$/.exec(n))) return { name: 'brightness', input: { level: Number(m[1]) } };
  if ((m = /^(aumenta|sobe|baixa|diminui|desce|raise|increase|lower|decrease|turn up|turn down) (?:o |the )?(?:screen )?(?:brilho|brightness)(?: do ecra| do monitor)?$/.exec(n))) return { name: 'brightness', input: { change: /^(?:aumenta|sobe|raise|increase|turn up)/.test(m[1]) ? 15 : -15 } };
  if (loose && /^(?:brilho|brightness) (?:\+|mais|up|menos|down)$/.test(n)) return { name: 'brightness', input: { change: /[+]|mais|up/.test(n) ? 15 : -15 } };
  if (/^(?:(?:tira|tirar|faz|guarda|take|save|grab) )?(?:uma |um |a )?(?:captura(?: (?:de|do) ecra)?|print(?: (?:do|de) ecra)?|screenshot|foto (?:do|ao) ecra)$/.test(n)) return { name: 'take_screenshot', input: {} };
  if (new RegExp(`^(?:bloqueia|bloquear|tranca|lock) (?:${MACHINE}|(?:o |the |my )?(?:ecra|screen))$`).test(n) || (loose && /^(?:bloquear|bloqueia|lock)$/.test(n))) return { name: 'lock_pc', input: {} };
  for (const [action, verb, alone] of [['shutdown', 'desliga|desligar|encerra|encerrar|shut ?down|turn off|power off', 'desligar|desliga|encerrar|shut ?down|off'], ['restart', 'reinicia|reiniciar|restart|reboot', 'reiniciar|reinicia|restart|reboot'], ['sleep', 'suspende|suspender|adormece|sleep|suspend', 'suspender|suspende|sleep|suspend']])
    if (new RegExp(`^(?:${verb}) ${MACHINE}$`).test(n) || (loose && new RegExp(`^(?:${alone})$`).test(n))) return { name: 'power', input: { action } };
  if (new RegExp(`^(?:poe|put) ${MACHINE} (?:a dormir|to sleep|em suspensao)$`).test(n)) return { name: 'power', input: { action: 'sleep' } };
  if (/^(?:cancela|cancelar|cancel|nao desligues|don t shut down)(?: (?:o |the )?(?:desligar|encerramento|reinicio|shutdown|restart))?$/.test(n) && (loose || n.split(' ').length > 1)) return { name: 'power', input: { action: 'cancel' } };
  if (loose && /^(?:pausa|pause|play|continua)$/.test(n)) return { name: 'media_control', input: { action: 'play_pause' } };
  if (loose && /^(?:proxima|seguinte|next)$/.test(n)) return { name: 'media_control', input: { action: 'next_track' } };
  if (loose && /^(?:anterior|previous)$/.test(n)) return { name: 'media_control', input: { action: 'previous_track' } };
  return null;
}
module.exports = { createPcControl, pcDefinitions, pcOrder };
