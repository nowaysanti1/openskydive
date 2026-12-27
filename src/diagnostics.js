'use strict';
// "Copiar diagnóstico": o que ajuda a perceber um problema, e só isso. Tudo o que entra está nesta lista; o que for novo fica de fora até alguém o pôr aqui.
// Nunca leva chaves, conversas, nome, memória, notas, caminhos, nomes de ficheiros, programas ou aparelhos.
const word = (v, list) => (list.includes(v) ? v : 'outro'), yes = (v) => (v ? 'sim' : 'não'), gb = (n) => (Number.isFinite(n) ? `${(n / 2 ** 30).toFixed(1)} GB` : '?');
const IAS = ['groq', 'openskydive', 'claude', 'claudecode', 'gemini', 'grok', 'openai'];
const CODE = /^[a-zA-Z0-9_-]{1,24}$/;
function diagnostics({ version, windows, ram, free, cores, config: c = {}, ready = {}, online, errors = [], voices = 0, state = {}, now = Date.now() }) {
  const p = Object.entries(c.permissions || {}).filter(([k, v]) => CODE.test(k) && ['auto', 'ask', 'never'].includes(v)).map(([k, v]) => `${k}=${v}`).join(' ');
  return [`OpenSkydive ${/^\d+\.\d+\.\d+$/.test(version) ? version : '?'}`, `Windows ${/^[\d.]+$/.test(windows) ? windows : '?'}, ${Number(cores) || '?'} núcleos, memória ${gb(ram)} (livre ${gb(free)}), internet ${yes(online)}`,
    `Língua ${word(c.language, ['pt', 'en', 'auto'])}; IA ${c.provider ? word(c.provider, IAS) : 'nenhuma'} (pronta: ${yes(ready.provider)}; do PC: ${yes(ready.local)}; continuar com a do PC: ${yes(c.fallback)})`,
    `Voz ${word(c.voice, ['auto', 'windows'])} (${Number(voices) || 0} no Windows); ouvir ${word(c.hearing, ['auto', 'local'])}, modelo ${word(c.localSize, ['accurate', 'fast'])}; ativação ${word(c.wakeMode, ['wake', 'always'])} ${word(c.wakeWord, ['jarvis', 'skydive', 'openskydive', 'custom'])}, ${word(c.wakeLevel, ['low', 'normal', 'high'])}`,
    `Microfone ${word(c.micLevel, ['low', 'normal', 'high'])}, ruído ${word(c.noise, ['off', 'normal', 'strong'])}, próprio escolhido: ${yes(c.micId)}; vozes conhecidas: ${yes(c.knownOnly)}; indicador: ${yes(c.overlay)}`,
    `Agora: microfone ${yes(state.mic)}, gaming ${yes(state.gaming)}, tradutor ${yes(state.translator)}, pausa ou chamada ${yes(state.quiet)}`, `Permissões: ${p || '?'}`,
    `Últimos erros: ${errors.filter((e) => CODE.test(e.code)).slice(-12).map((e) => `${e.code} há ${Math.max(0, Math.round((now - e.at) / 60_000))} min`).join(', ') || 'nenhum'}`].join('\r\n');
}
// Erros do Windows em palavras que se percebem. null: não se conhece.
const KNOWN = [[/ENOSPC|disk full|not enough space/i, 'nospace'], [/EACCES|EPERM|access is denied|permission denied/i, 'noaccess'], [/ENOMEM|out of memory|allocation failed/i, 'nomemory'], [/ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|EAI_AGAIN|fetch failed|ERR_INTERNET|net::ERR/i, 'network'], [/encrypt/i, 'noencrypt'], [/winhelper|helper (?:exited|stopped)|powershell/i, 'nohelper']];
const friendly = (detail) => KNOWN.find(([re]) => re.test(String(detail || '')))?.[1] || null;
module.exports = { diagnostics, friendly };
