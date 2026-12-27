'use strict';
let pluginView = null;
const pluginResults = new Map(); // id -> [texto, tipo]
const make = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const pluginError = (r) => { const known = STRINGS.pt[`e_${r.code}`] && r.code !== 'other'; return `${t(known ? `e_${r.code}` : 'e_other')}${r.detail && (!known || ['mcperror', 'mcpstopped'].includes(r.code)) ? ` ${r.detail}` : ''}`; };
function noteResult(id, r) { pluginResults.set(id, r.ok ? [t(`t_${r.code}`, r.detail), 'ok'] : [pluginError(r), 'bad']); }

function pluginCard({ id, icon, title, text, hint, on, extra = [], rows = null }) {
  const card = make('section', { className: 'card' });
  card.dataset.plugin = id;
  const sw = make('input', { type: 'checkbox', className: 'switch', checked: on });
  sw.setAttribute('role', 'switch'); sw.setAttribute('aria-label', title); sw.dataset.tip = 'tip_pluginOn';
  sw.addEventListener('change', async () => { pluginResults.delete(id); pluginView = await sky.togglePlugin(id, sw.checked); renderPlugins(); document.querySelector(`[data-plugin="${id}"] .switch`)?.focus(); });
  const test = make('button', { type: 'button', className: 'secondary', textContent: t('test_plugin'), disabled: !on });
  test.dataset.tip = 'tip_pluginTest';
  test.addEventListener('click', async () => {
    pluginResults.set(id, [t('testingPlugin'), '']); renderPlugins();
    noteResult(id, await sky.testPlugin(id).catch((e) => ({ ok: false, code: 'other', detail: e.message })));
    renderPlugins();
    document.querySelector(`[data-plugin="${id}"] .secondary`)?.focus();
  });
  const [msg, kind] = pluginResults.get(id) || ['', ''];
  const result = make('p', { className: `result ${kind}`, textContent: msg });
  result.setAttribute('role', 'status');
  card.append(svgIcon(icon), make('div', {}, make('h2', { textContent: title }), make('p', { textContent: text }), make('p', { className: 'hint', textContent: hint })), sw, make('div', { className: 'act' }, test, ...extra, result));
  if (rows?.length) card.append(make('ul', {}, ...rows));
  return card;
}
const row = (text, button) => make('li', {}, make('span', { textContent: text }), button);
function renderPlugins() {
  if (!pluginView || $('plugins').hidden) return;
  const cards = pluginView.builtin.map(({ id, on }) => pluginCard({
    id, on, icon: id, title: t(`pl_${id}`), text: t(`pd_${id}`), hint: t(`pn_${id}`),
    rows: id === 'notes' ? pluginView.notes.map((n) => row(n.text, iconButton('trash', 'tip_noteDelete', n.text, async () => { pluginView = await sky.removeNote(n.id); renderPlugins(); })))
      : id === 'timers' ? pluginView.timers.map((x) => row(`${new Date(x.due).toLocaleTimeString(config.language === 'en' ? 'en-GB' : 'pt-PT', { hour: '2-digit', minute: '2-digit' })}${x.label ? `  ${x.label}` : ''}`, iconButton('trash', 'tip_timerCancel', x.label, async () => { pluginView = await sky.cancelTimer(x.id); renderPlugins(); })))
      : id === 'reminders' ? pluginView.reminders.map((x) => row(`${new Date(x.due).toLocaleString(config.language === 'en' ? 'en-GB' : 'pt-PT', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}${x.repeat !== 'none' ? ` (${t(`rep_${x.repeat}`)})` : ''}  ${x.label || (x.alarm ? t('alarmWord') : '')}`, iconButton('trash', 'tip_reminderDelete', x.label, async () => { pluginView = await sky.cancelTimer(x.id); renderPlugins(); }))) : null,
  }));
  cards.push(...pluginView.custom.map((m) => {
    const ask = make('select', {}, new Option(t('askAlways'), 'ask', false, m.ask === 'ask'), new Option(t('askReads'), 'auto', false, m.ask === 'auto'));
    ask.setAttribute('aria-label', t('permissions'));
    ask.addEventListener('change', async () => { pluginView = await sky.askPlugin(m.id, ask.value); });
    const remove = make('button', { type: 'button', className: 'link danger', textContent: t('remove') });
    remove.dataset.tip = 'tip_pluginRemove';
    remove.addEventListener('click', async () => { pluginView = await sky.removePlugin(m.id); renderPlugins(); });
    const state = m.status === 'off' ? t('off') : m.status === 'error' ? `${t('st_error')} ${pluginError(m)}` : t(`st_${m.status}`, m.tools.join(', '));
    return pluginCard({ id: m.id, on: m.on, icon: 'custom', title: m.name, text: m.target, hint: state + (m.tools.length > 15 ? ` ${t('manyTools')}` : ''), extra: [ask, remove] });
  }));
  $('plugin-list').replaceChildren(...cards);
  labelTips();
}
async function openPlugins() {
  leaveTalk();
  showPage('plugins'); stopMicTest();
  tuck(); renderChats();
  pluginView = await sky.plugins();
  renderPlugins();
}
$('open-plugins').addEventListener('click', openPlugins);
$('plugins-back').addEventListener('click', () => openTalk());
$('plugin-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const show = (text, kind = '') => { $('plugin-result').textContent = text; $('plugin-result').className = `result ${kind}`; };
  $('plugin-add').disabled = true; show(t('testingPlugin'));
  const r = await sky.addPlugin({ name: $('plugin-name').value, target: $('plugin-target').value, values: $('plugin-values').value }).catch((err) => ({ code: 'other', detail: err.message }));
  $('plugin-add').disabled = false;
  if (!r.ok) return show(r.code === 'canceled' ? t('pl_canceled') : /^pl_/.test(r.code) ? t(r.code) : pluginError(r), r.code === 'canceled' ? '' : 'bad');
  for (const id of ['plugin-name', 'plugin-target', 'plugin-values']) $(id).value = '';
  noteResult(r.id, r.result); pluginView = r.view; renderPlugins();
  show(t('pl_added'), 'ok');
});
sky.onEvent(({ type, data }) => { if (type === 'plugins') { pluginView = data; renderPlugins(); } });
