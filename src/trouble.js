'use strict';
// O que se diz em voz alta quando algo falha: o que aconteceu e o que fazer. O ecrã mostra o resto.
const NAMES = { groq: 'o Groq', openskydive: 'a OpenSkydive AI', claude: 'o Claude', claudecode: 'o Claude Code', gemini: 'o Gemini', grok: 'o Grok', openai: 'o ChatGPT' };
const NAMES_EN = { groq: 'Groq', openskydive: 'the OpenSkydive AI', claude: 'Claude', claudecode: 'Claude Code', gemini: 'Gemini', grok: 'Grok', openai: 'ChatGPT' };
const cap = (s) => s[0].toUpperCase() + s.slice(1);
const span = (s, en) => {
  const [n, one, many] = s < 90 ? [Math.ceil(s), en ? 'second' : 'segundo', en ? 'seconds' : 'segundos'] : s < 5400 ? [Math.ceil(s / 60), en ? 'minute' : 'minuto', en ? 'minutes' : 'minutos'] : [Math.ceil(s / 3600), en ? 'hour' : 'hora', en ? 'hours' : 'horas'];
  return `${n} ${n === 1 ? one : many}`;
};

// Só a razão, para se poder dizer a seguir o que se vai fazer.
function reason({ code, wait }, provider, online = true) {
  const pt = cap(NAMES[provider] || 'a IA'), en = cap(NAMES_EN[provider] || 'the AI');
  if (code === 'network' && !online) return { pt: 'Estamos sem internet.', en: 'There is no internet.' };
  return {
    network: { pt: `${pt} não está a responder.`, en: `${en} is not answering.` },
    timeout: { pt: `${pt} está a demorar demasiado.`, en: `${en} is taking too long.` },
    ratelimit: { pt: `${pt} chegou ao limite de pedidos.`, en: `${en} reached its request limit.`, wait: true },
    nocredit: { pt: 'A conta desta IA está sem saldo.', en: 'This AI account has no credit.' },
    invalid: { pt: 'A chave desta IA não funciona. Vê nas Definições.', en: "This AI's key doesn't work. Check it in Settings." },
    forbidden: { pt: 'A chave desta IA não tem permissão. Vê nas Definições.', en: "This AI's key isn't allowed. Check it in Settings." },
    notloggedin: { pt: 'O Claude Code precisa que inicies sessão.', en: 'Claude Code needs you to sign in.' },
    notinstalled: { pt: 'O Claude Code não está instalado neste PC.', en: 'Claude Code is not installed on this PC.' },
    localai: { pt: 'A IA deste PC não respondeu.', en: "The AI on this PC didn't answer." },
    noollama: { pt: 'Falta o Ollama para usar a IA deste PC.', en: 'Ollama is missing, so the AI on this PC cannot run.' },
    refusal: { pt: 'A IA recusou este pedido.', en: 'The AI declined this request.' },
    nospace: { pt: 'O disco está cheio. Liberta algum espaço e tenta outra vez.', en: 'The disk is full. Free some space and try again.' },
    noaccess: { pt: 'O Windows não me deixou mexer num ficheiro.', en: 'Windows did not let me use a file.' },
    nomemory: { pt: 'O PC ficou sem memória. Fecha alguns programas.', en: 'The PC ran out of memory. Close some programs.' },
    localstt: { pt: 'Não consegui perceber o que disseste. O reconhecimento de fala falhou.', en: "I couldn't make out what you said. Speech recognition failed." },
  }[code] || { pt: 'Algo correu mal. O motivo está no ecrã.', en: 'Something went wrong. The reason is on screen.' };
}
function spoken(e, provider, online = true) {
  const r = reason(e, provider, online);
  if (e.code === 'network' && !online) return { pt: `${r.pt} Ainda posso abrir programas, pôr temporizadores e guardar notas.`, en: `${r.en} I can still open programs, set timers and save notes.` };
  if (e.code === 'ratelimit' && e.wait) return { pt: `${r.pt} Tenta daqui a ${span(e.wait, false)}.`, en: `${r.en} Try again in ${span(e.wait, true)}.` };
  if (['network', 'timeout', 'ratelimit', 'localai'].includes(e.code)) return { pt: `${r.pt} Tenta daqui a pouco.`, en: `${r.en} Try again in a while.` };
  return { pt: r.pt, en: r.en };
}
module.exports = { spoken, reason, span };
