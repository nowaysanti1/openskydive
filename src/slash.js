'use strict';
// "/nome texto" escrito na caixa. Devolve o que fazer, sem passar pela IA:
// { commands } corre já · { ui } é com a janela · { show } só mostra · { ask } precisa mesmo da IA para perceber.
const { findFeature, nearestFeature, cmdName } = require('../ui/features');
const { pcOrder } = require('./pccontrol');
const { reminderOrder } = require('./plugins/reminders');
const { parseCommands, parsePlugin } = require('./commands');
const PLUGIN_NAMES = { spotify: 'Spotify', youtube: 'YouTube', weather: ['Tempo', 'Weather'], notes: ['Notas', 'Notes'], timers: ['Temporizadores', 'Timers'], reminders: ['Lembretes', 'Reminders'] };
const LIST = /^(?:lista|listar|ver|mostra|mostrar|list|show)$/i, REMOVE = /^(?:apaga|apagar|cancela|cancelar|elimina|eliminar|delete|remove|cancel)(?:\s+(.+))?$/i;

function slash(text, { pluginOn = () => true, files = null } = {}) {
  const m = /^\/\s*(\S*)\s*([\s\S]*)$/.exec(text.trim());
  if (!m) return null;
  const word = m[1], rest = m[2].trim().replace(/\s+/g, ' ');
  const f = findFeature(word);
  const both = (fn) => ({ show: { pt: fn(false), en: fn(true) } });
  if (!f) {
    if (!word) return { ui: 'help' };
    const near = nearestFeature(word);
    return both((en) => (en ? `I don't know /${word}. ${near ? `Did you mean /${cmdName(near, true)}?` : 'Type /help to see them all.'}` : `Não conheço /${word}. ${near ? `Querias dizer /${cmdName(near)}?` : 'Escreve /ajuda para veres todos.'}`));
  }
  const examples = (lead) => both((en) => `${lead ? `${lead[en ? 1 : 0]} ` : `${f.desc[en ? 'en' : 'pt']}. `}${en ? 'Examples' : 'Exemplos'}: ${f.slash[en ? 'en' : 'pt'].join(' · ')}`);
  const one = (c) => (c ? { commands: [c] } : null);
  if (['new', 'plugins', 'settings', 'help'].includes(f.id)) return { ui: f.id };
  if (f.id === 'pause') {
    if (/^(?:retomar|retoma|resume|fim|off)$/i.test(rest)) return { ui: 'resume' };
    const n = /^(\d+)(?:\s*(?:min(?:utos?|utes?)?))?$/i.exec(rest)?.[1];
    return !rest || n === '15' ? { ui: 'pause15' } : n === '60' || /^(?:1\s*(?:h|hora|hour)|uma hora|one hour)$/i.test(rest) ? { ui: 'pause60' } : examples(['A pausa pode ser de 15 ou 60 minutos.', 'A pause can be 15 or 60 minutes.']);
  }
  if (f.plugin && !pluginOn(f.plugin)) { const n = PLUGIN_NAMES[f.plugin], name = (en) => (Array.isArray(n) ? n[en ? 1 : 0] : n); return both((en) => (en ? `${name(true)} is turned off. Turn it on in /plugins.` : `${name(false)} está desligado. Liga-o em /plugins.`)); }
  if (f.id === 'time') return one({ name: 'current_time', input: {} });
  if (f.id === 'gaming') return !rest || /^(?:on|liga|ligar|ativa|ativar|entrar)$/i.test(rest) ? one({ name: 'gaming_mode', input: { on: true } }) : /^(?:off|sai|sair|desliga|desligar|desativar|stop|exit|leave)$/i.test(rest) ? one({ name: 'gaming_mode', input: { on: false } }) : examples();
  if (f.id === 'translate') return !rest || /^(?:on|liga|ligar)$/i.test(rest) ? one({ name: 'translator_mode', input: { on: true } }) : /^(?:off|sai|sair|desliga|desligar|stop|exit)$/i.test(rest) ? one({ name: 'translator_mode', input: { on: false } }) : { translate: rest };
  if (f.id === 'files') {
    if (!rest) return examples();
    const c = files?.(rest) || files?.(`procura ${rest}`);
    return one(c) || examples(['Não percebi esse pedido.', "I didn't get that."]);
  }
  if (f.id === 'status') {
    const k = findWord(rest), focus = /^(?:memoria|ram|memory)$/.test(k) ? 'memory' : /^(?:processador|cpu|processor)$/.test(k) ? 'cpu' : /^(?:disco|espaco|disk|space)$/.test(k) ? 'disk' : null;
    return !rest || focus ? one({ name: 'pc_status', input: focus ? { focus } : {} }) : examples();
  }
  if (f.id === 'pc') {
    // "/volume 30" e "/brilho 60" também servem.
    const w = findWord(word), full = /^(?:volume|brilho|brightness)$/.test(w) ? `${w} ${rest}`.trim() : rest;
    if (!rest) return examples();
    const app = /^(?:volume|som|sound)\s+(?!(?:mais|menos|up|down)$)(\D+?)\s+(\d{1,3})\s*%?$/i.exec(full);
    const c = app && !/^(?:a|para|to|at|em)$/i.test(app[1]) ? { name: 'set_volume', input: { app: app[1], level: Number(app[2]) } } : pcOrder(full, true);
    return one(c) || examples(['Não percebi esse pedido.', "I didn't get that."]);
  }
  if (f.id === 'reminder' || f.id === 'alarm') {
    const alarm = f.id === 'alarm';
    if (!rest) return { commands: [{ name: 'reminder', input: { action: 'list' } }], also: examples().show };
    if (LIST.test(rest)) return one({ name: 'reminder', input: { action: 'list' } });
    const del = REMOVE.exec(rest);
    if (del) return one({ name: 'reminder', input: { action: 'cancel', ...(del[1] ? { text: del[1].replace(/^(?:o |the )?(?:lembrete |reminder )?(?:de |do |da |to |about )?/i, '') } : {}) } });
    const t = parsePlugin(`lembra-me ${rest}`); // "daqui a 10 minutos"
    if (t && pluginOn('timers')) return one(t);
    return one(reminderOrder(`${alarm ? 'alarme' : 'lembra-me'} ${rest}`)) || examples(['Falta o dia ou a hora, ou não os percebi.', "The day or time is missing, or I didn't get it."]);
  }
  if (f.id === 'timer') {
    if (!rest || LIST.test(rest)) return { commands: [{ name: 'timer', input: { action: 'list' } }], ...(rest ? {} : { also: examples().show }) };
    if (REMOVE.test(rest)) return one({ name: 'timer', input: { action: 'cancel' } });
    return one(parsePlugin(`temporizador de ${rest}`)) || examples(['Não percebi quanto tempo.', "I didn't get how long."]);
  }
  if (f.id === 'notes') {
    if (!rest || LIST.test(rest)) return one({ name: 'notes', input: { action: 'list' } });
    const del = REMOVE.exec(rest);
    if (del) return del[1] ? one({ name: 'notes', input: { action: 'delete', text: del[1].replace(/^(?:a |the )?(?:nota |note )?(?:de |do |da |sobre |about )?/i, '') } }) : examples();
    return one({ name: 'notes', input: { action: 'add', text: rest } });
  }
  if (f.id === 'spotify') return one(rest ? { name: 'show_search_results', input: { query: rest, site: 'spotify' } } : { name: 'spotify_now_playing', input: {} });
  if (!rest) return examples();
  if (f.id === 'youtube') return one({ name: 'play_youtube', input: { query: rest } });
  if (f.id === 'search') return one({ name: 'show_search_results', input: { query: rest, site: 'google' } });
  if (f.id === 'weather') { const d = /^(.*?)\s*(hoje|amanhã|amanha|agora|today|tomorrow|now)?$/i.exec(rest); return d[1] ? one({ name: 'get_weather', input: { place: d[1].replace(/^(?:em|no|na|in)\s+/i, ''), day: /amanh|tomorrow/i.test(d[2] || '') ? 1 : 0 } }) : examples(); }
  const c = parseCommands(`${f.id === 'open' ? 'abre' : 'fecha'} ${rest}`);
  return c ? { commands: c } : { ask: `${f.id === 'open' ? 'abre' : 'fecha'} ${rest}` };
}
const findWord = (w) => w.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
module.exports = { slash };
