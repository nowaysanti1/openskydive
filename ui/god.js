'use strict';
/* Modo deus: entrar com o GitHub, escolher o tema em qualquer data e, só o dono, preparar a lista de administradores. */
let god = { state: 'out', theme: 'auto' }, found = null;
function renderGod() {
  const g = god, waiting = g.state === 'waiting', inside = g.state === 'in';
  $('god-hint').textContent = g.error && STRINGS.pt[`god_${g.error}`] ? t(`god_${g.error}`)
    : waiting ? (g.code ? t('godWaiting') : t('godStarting')) : !inside ? t('godHint')
    : g.active ? t(g.owner ? 'godOwner' : 'godAdmin', g.name || g.login) : g.admin ? t('godStale') : t('godNot', g.login);
  $('god-code').hidden = !waiting || !g.code; $('god-number').textContent = g.code || '';
  $('god-in').hidden = waiting || inside; $('god-open').hidden = !waiting || !g.code; $('god-cancel').hidden = !waiting;
  $('god-check').hidden = $('god-out').hidden = !inside;
  $('god-theme-row').hidden = !g.active; $('god-theme').value = g.theme;
  $('god-people').hidden = !(g.owner && g.active);
  $('god-list').replaceChildren(...(g.admins || []).map((a) => make('li', {}, make('span', { textContent: `${a.name} (${a.id})` }), iconButton('trash', 'tip_godRemove', a.name, () => preparePeople({ remove: a.id })))));
  if (!(g.admins || []).length) $('god-list').append(make('li', { className: 'hint', textContent: t('godNobody') }));
}
const godDo = async (action, v) => { god = await sky.god(action, v); renderGod(); };
function godResult(text, ok) { $('god-result').textContent = text; $('god-result').className = `result ${ok ? 'ok' : 'bad'}`; }
async function preparePeople(change) {
  const r = await sky.god('prepare', change);
  godResult(r.ok ? t(r.missing ? 'godPasteNew' : 'godPaste') : t(`god_${r.code}`), r.ok);
  if (r.ok) clearFound();
}
function clearFound() { found = null; $('god-found').hidden = true; $('god-agreed').checked = false; $('god-add').disabled = true; $('god-login').value = ''; }
$('god-in').addEventListener('click', () => { god = { ...god, state: 'waiting', code: '', error: '' }; renderGod(); godDo('sign-in'); });
$('god-open').addEventListener('click', () => sky.god('open'));
$('god-cancel').addEventListener('click', () => godDo('cancel'));
$('god-check').addEventListener('click', () => godDo('check'));
$('god-out').addEventListener('click', () => godDo('sign-out'));
$('god-theme').addEventListener('change', (e) => godDo('theme', e.target.value));
$('god-agreed').addEventListener('change', (e) => { $('god-add').disabled = !e.target.checked; });
$('god-find').addEventListener('submit', async (e) => {
  e.preventDefault(); godResult('', true);
  const name = $('god-login').value; clearFound(); $('god-login').value = name;
  const r = await sky.god('find', name);
  if (!r.ok) return godResult(t(`god_${r.code}`), false);
  found = r; $('god-who').textContent = t('godFound', r.login, r.id, r.since); $('god-name').value = r.login; $('god-found').hidden = false;
});
$('god-add').addEventListener('click', () => { if (found) preparePeople({ add: { id: found.id, name: $('god-name').value.trim() || found.login }, agreed: $('god-agreed').checked }); });
sky.onEvent(({ type, data }) => { if (type === 'god') { god = data; renderGod(); } });
sky.god('view').then((g) => { god = g; if (config) renderGod(); });
