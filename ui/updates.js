'use strict';
/* ---------- versões novas ---------- */
let update = null;
const megas = (n) => `${Math.round(n / 2 ** 20)} MB`;
function renderUpdate() {
  if (!update || !config) return; const u = update, n = u.next, is = (...s) => s.includes(u.state);
  $('update-now').textContent = t('updateNow', u.version); $('opt-updates').checked = config.updates;
  $('update-check').disabled = is('checking', 'downloading'); $('update-check').hidden = is('ready', 'downloading') || !!n;
  $('update-get').hidden = !n || !is('found', 'failed'); if (n) $('update-get').textContent = t('updateGet', megas(n.size));
  $('update-cancel').hidden = !is('downloading'); $('update-install').hidden = !is('ready');
  $('update-notes').hidden = !n; $('update-notes').textContent = n ? `${t('updateNew', n.version)}\n${n.notes}` : '';
  $('update-result').textContent = u.code === 'dev' ? t('updateDev') : is('failed') ? t(`update_${u.code}`) : is('idle', 'found') ? '' : t(`update_${u.state}`, u.pct); $('update-result').className = `result ${is('failed') ? 'bad' : is('none', 'ready') ? 'ok' : ''}`;
  const b = $('open-update'); b.hidden = !n; if (n) b.querySelector('span').textContent = t('updateBadge', n.version);
}
for (const [id, action] of [['update-check', 'check'], ['update-get', 'get'], ['update-cancel', 'cancel'], ['update-install', 'install']]) $(id).addEventListener('click', async () => { update = await sky.update(action); renderUpdate(); if (!$(id).offsetParent) [...document.querySelectorAll('#updates button')].find((b) => b.offsetParent)?.focus(); });
$('opt-updates').addEventListener('change', (e) => change({ updates: e.target.checked }));
$('open-update').addEventListener('click', () => { openSetup(); openTab('general'); $('updates').scrollIntoView(); });
sky.onEvent(({ type, data }) => { if (type === 'update') { update = data; renderUpdate(); } });

/* ---------- diagnóstico ---------- */
$('diag-copy').addEventListener('click', async () => { $('diag-text').textContent = await sky.diagnostics(); $('diag-text').hidden = false; $('diag-result').textContent = t('diagCopied'); });

/* ---------- procurar nas definições ---------- */
const flat = (s) => s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Outras palavras para a mesma coisa.
const ALSO = { 'key-form': 'api chave key token', 'opt-overlay': 'bolinha cantos janela flutuante overlay', 'opt-speed': 'rapido lento depressa devagar fast slow', 'opt-noise': 'eco filme televisao barulho noise', 'shortcut-set': 'teclas teclado atalho keyboard hotkey', 'chats-export': 'guardar copiar backup', 'opt-startup': 'arrancar ligar pc boot', 'update-check': 'versao atualizar update', 'diag-copy': 'erro problema ajuda suporte bug', 'opt-text-size': 'letras fonte font' };
function settingsIndex() {
  const out = [];
  for (const pane of document.querySelectorAll('#setup .pane:not(#pane-ready)')) {
    const tab = pane.id.slice(5), where = $(`tab-${tab}`).textContent;
    for (const box of pane.querySelectorAll('fieldset, #key-form')) {
      if (box.hidden) continue; const title = box.querySelector('legend')?.textContent || '';
      if (title) out.push({ tab, where, label: title, at: box, words: flat(`${title} ${where} ${[...box.querySelectorAll('.hint')].map((h) => h.textContent).join(' ')}`), main: flat(title) });
      for (const c of box.querySelectorAll('input[id], select[id], button[id]')) {
        if (c.closest('[hidden]') && c.closest('[hidden]') !== c) continue; if (c.hidden) continue;
        const label = (c.tagName === 'BUTTON' ? c.textContent : c.closest('label')?.querySelector('span')?.textContent || document.querySelector(`label[for="${c.id}"]`)?.textContent || c.getAttribute('aria-label') || '').trim(); if (!label) continue;
        const options = c.tagName === 'SELECT' && c.options.length < 12 ? [...c.options].map((o) => o.textContent).join(' ') : '';
        out.push({ tab, where: title && flat(title) !== flat(label) ? `${where} · ${title}` : where, label, at: c, words: flat(c.tagName === 'BUTTON' ? `${label} ${ALSO[c.id] || ''}` : `${label} ${title} ${options} ${c.dataset.tip ? t(c.dataset.tip) : ''} ${ALSO[c.id] || ''}`), main: flat(label) });
      }
    }
  }
  return out;
}
function findSettings(q) {
  const words = flat(q).split(' ').filter((w) => w.length > 1 || /\d/.test(w)), seen = new Set(); if (!words.length) return [];
  return settingsIndex().map((x) => ({ ...x, score: words.every((w) => x.words.includes(w)) ? words.filter((w) => x.main.includes(w)).length * 2 + (x.main.startsWith(words[0]) ? 1 : 0) + 1 : 0 })).filter((x) => x.score && !seen.has(`${x.tab}|${x.main}`) && seen.add(`${x.tab}|${x.main}`)).sort((a, b) => b.score - a.score).slice(0, 8);
}
function showFound() {
  const q = $('find-setting').value.trim(), hits = q ? findSettings(q) : []; $('found').hidden = !q; $('found-none').hidden = !q || hits.length > 0;
  $('found').replaceChildren(...hits.map((h) => {
    const b = make('button', { type: 'button' }, make('b', { textContent: h.label }), make('small', { textContent: h.where }));
    b.addEventListener('click', () => {
      $('find-setting').value = ''; showFound(); openTab(h.tab); const row = h.at.closest('.option') || h.at; row.scrollIntoView({ block: 'center' }); (h.at.matches('input, select, button') ? h.at : h.at.querySelector('input, select, button'))?.focus({ preventScroll: true });
      row.classList.add('hit'); setTimeout(() => row.classList.remove('hit'), 2200);
    });
    return make('li', {}, b);
  }));
}
$('find-setting').addEventListener('input', showFound);
$('find-setting').addEventListener('keydown', (e) => { if (e.key === 'Escape' && e.target.value) { e.target.value = ''; showFound(); e.stopPropagation(); } else if (e.key === 'Enter' || e.key === 'ArrowDown') { const b = $('found').querySelector('button'); if (b) { e.preventDefault(); if (e.key === 'Enter') b.click(); else b.focus(); } } });
