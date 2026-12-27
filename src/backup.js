'use strict';
// Não parar a meio: se a IA escolhida falhar antes de responder, faz sem IA o que souber fazer
// e, só se a pessoa ligou essa opção, continua com a IA deste PC. Nunca passa para outro serviço da internet.
const { ApiError } = require('./providers/http');
const { parseCommands, runCommands } = require('./commands');
const { reason } = require('./trouble');

const FIRST_MS = 45_000, NEXT_MS = 90_000; // sem sinal de vida durante este tempo, desiste

// Repete o que a IA vai enviando e desiste se ela ficar calada. Enquanto uma ação decorre (por exemplo, à espera de ti), não conta.
async function* watched(start, signal, working, first = FIRST_MS, next = NEXT_MS) {
  const ctl = new AbortController(), stop = () => ctl.abort();
  if (signal?.aborted) stop(); else signal?.addEventListener('abort', stop, { once: true });
  const it = start(ctl.signal)[Symbol.asyncIterator]();
  let limit = first, late = false;
  try {
    for (;;) {
      let quiet = 0, clock;
      const step = Math.min(500, limit / 4);
      const silence = new Promise((_, no) => { clock = setInterval(() => { quiet = working() ? 0 : quiet + step; if (quiet >= limit) { late = true; no(new ApiError('timeout')); stop(); } }, step); });
      const got = it.next();
      got.catch(() => {});
      let r;
      try { r = await Promise.race([got, silence]); } finally { clearInterval(clock); }
      if (r.done) return;
      limit = next;
      yield r.value;
    }
  } finally {
    signal?.removeEventListener('abort', stop);
    stop();
    if (!late) await it.return?.().catch?.(() => {}); // se ficou preso, não se espera por ele
  }
}

// backup(): { on, ready } da IA deste PC. local(o): responde com ela.
function createBackup({ backup, local, online = () => true, working = () => false, now = Date.now, firstMs, nextMs }) {
  const blocked = new Map(); // IA -> até quando disse para não insistir
  async function* chat(id, provider, isLocal, o) {
    let error;
    const rest = (blocked.get(id) || 0) - now();
    if (isLocal) { yield { by: 'local' }; yield* provider.chat(o); return; }
    if (!online()) error = new ApiError('network', 'offline');
    else if (rest > 0 && backup().on && backup().ready) error = new ApiError('ratelimit', '', 429, Math.ceil(rest / 1000));
    else {
      let started = false;
      try {
        for await (const ev of watched((signal) => provider.chat({ ...o, signal }), o.signal, working, firstMs, nextMs)) {
          if (!started) { started = true; yield { by: id }; }
          yield ev;
        }
        blocked.delete(id);
        return;
      } catch (e) {
        // Já tinha começado a responder ou a agir: repetir podia fazer a mesma coisa duas vezes.
        if (started || o.signal?.aborted || e.name === 'AbortError' || e.code === 'refusal') throw e;
        error = e;
        if (e.code === 'ratelimit') blocked.set(id, now() + (e.wait || 60) * 1000);
      }
    }
    const commands = parseCommands(o.history.at(-1).text);
    if (commands) { yield { by: 'commands' }; yield { text: await runCommands(commands, o.runTool, o.userLang) }; return; }
    const b = backup();
    if (!b.on || !b.ready) { error.offer = b.ready; throw error; }
    const why = reason(error, id, online());
    yield { fallback: { from: id, code: error.code || 'other' }, say: { pt: `${why.pt} Respondo com a IA deste PC, que é mais lenta.`, en: `${why.en} I'll answer with the AI on this PC, which is slower.` } };
    yield { by: 'local' };
    yield* local(o);
  }
  return { chat, clear: () => blocked.clear() };
}
module.exports = { createBackup, watched };
