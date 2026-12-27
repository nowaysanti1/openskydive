'use strict';
/* ---------- dicas: ao passar o rato ou com o foco do teclado ---------- */
const svgIcon = (id) => {
  const ns = 'http://www.w3.org/2000/svg', s = document.createElementNS(ns, 'svg'), u = document.createElementNS(ns, 'use');
  s.setAttribute('aria-hidden', 'true'); u.setAttribute('href', `#i-${id}`); s.append(u);
  return s;
};
function iconButton(icon, tip, about, onClick) {
  const b = Object.assign(document.createElement('button'), { type: 'button', className: 'icon' });
  b.dataset.tip = tip; b.append(svgIcon(icon));
  b.setAttribute('aria-label', about ? `${t(tip)}: ${about}` : t(tip));
  b.addEventListener('click', onClick);
  return b;
}
// Botões só com ícone ganham nome para leitores de ecrã; os que já têm texto ganham a descrição.
function labelTips() {
  for (const el of document.querySelectorAll('[data-tip]')) {
    if (!el.textContent.trim() && el.tagName === 'BUTTON') { if (!el.getAttribute('aria-label') || el.id) el.setAttribute('aria-label', t(el.dataset.tip)); } else el.setAttribute('aria-description', t(el.dataset.tip));
  }
  for (const el of document.querySelectorAll('[data-l]')) el.setAttribute('aria-label', t(el.dataset.l));
}
let tipTimer, tipFor = null;
function hideTip() { clearTimeout(tipTimer); tipFor = null; $('tip').hidden = true; }
function showTip(el, wait) {
  if (el === tipFor) return;
  hideTip(); tipFor = el;
  tipTimer = setTimeout(() => {
    if (!el.isConnected) return;
    const box = $('tip'), menu = el.closest('#pause-menu'), r = (menu || el).getBoundingClientRect(); // no menu da pausa fica por cima dele, sem tapar as opções
    box.textContent = t(el.dataset.tip); box.hidden = false;
    const w = box.offsetWidth, h = box.offsetHeight, below = !menu && r.bottom + 8 + h < innerHeight;
    // Na tira de ícones, a dica sai para o lado; no resto fica por baixo ou por cima.
    const side = $('app').classList.contains('rail') && el.closest('#side');
    box.style.left = `${Math.max(8, Math.min(innerWidth - w - 8, side ? r.right + 10 : r.left + r.width / 2 - w / 2))}px`;
    box.style.top = `${side ? Math.max(8, Math.min(innerHeight - h - 8, r.top + r.height / 2 - h / 2)) : below ? r.bottom + 8 : r.top - h - 8}px`;
  }, wait);
}
document.addEventListener('pointerover', (e) => { const el = e.target.closest?.('[data-tip]'); if (el) showTip(el, 400); else hideTip(); });
document.addEventListener('focusin', (e) => { const el = e.target.closest?.('[data-tip]'); if (el?.matches(':focus-visible')) showTip(el, 150); else hideTip(); });
document.addEventListener('focusout', hideTip);
document.addEventListener('pointerdown', hideTip);
document.addEventListener('scroll', hideTip, true);
document.addEventListener('pointerleave', hideTip);

/* ---------- barra lateral ---------- */
const narrow = matchMedia('(max-width: 760px)');
let tongue = null, chatNow = null, chatList = [];
function renderSide() {
  if (tongue !== config.language) { tongue = config.language; pluginResults.clear(); for (const id of ['mic-result', 'shortcut-result', 'chats-result', 'plugin-result', 'voice-error', 'memory-error']) $(id).textContent = ''; } // mensagens na língua antiga
  renderGod(); renderKnown(); renderGaming(); renderFolders(); labelTips(); renderHelp();
  const name = config.userName || '';
  $('me-name').textContent = name || t('noName');
  $('initials').textContent = name.split(/[\s-]+/).filter((w) => !/^(da|de|do|das|dos|e)$/i.test(w)).map((w) => w[0]).filter((c, i, a) => i === 0 || i === a.length - 1).join('').toUpperCase();
  $('who').textContent = config.provider ? nameOf(config.provider) : '';
  renderChats();
}
function setRail(rail, keep = true) {
  $('app').classList.toggle('rail', rail);
  $('side-toggle').setAttribute('aria-expanded', String(!rail));
  $('side-veil').hidden = rail || !narrow.matches || $('side').hidden;
  if (rail) { $('chat-query').hidden = true; $('find-chat').setAttribute('aria-expanded', 'false'); if ($('chat-query').value) { $('chat-query').value = ''; loadChats(); } }
  if (keep && !narrow.matches) sky.settings({ sidebar: !rail }).then((c) => { config = c; });
}
const fitSide = () => setRail(narrow.matches || !config.sidebar, false);
narrow.addEventListener('change', fitSide);
const tuck = () => { if (narrow.matches) setRail(true, false); }; // em janela pequena fecha depois de escolher
$('side-toggle').addEventListener('click', () => setRail(!$('app').classList.contains('rail')));
$('side-veil').addEventListener('click', () => setRail(true, false));
addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; hideTip(); if (narrow.matches && !$('app').classList.contains('rail')) { setRail(true, false); $('side-toggle').focus(); } });

async function loadChats() {
  const r = await sky.chats($('chat-query').value);
  chatList = r.list; chatNow = r.current;
  renderChats();
}
function renderChats() {
  const seen = $('talk').hidden ? null : chatNow;
  $('chats').replaceChildren(...chatList.map(({ id, title }) => {
    const li = document.createElement('li');
    li.classList.toggle('now', id === seen);
    const open = Object.assign(document.createElement('button'), { type: 'button', textContent: title });
    open.dataset.tip = 'tip_openChat';
    open.setAttribute('aria-description', t('tip_openChat'));
    if (id === seen) open.setAttribute('aria-current', 'true');
    open.addEventListener('click', () => showChat(id));
    li.append(open, iconButton('trash', 'tip_deleteChat', title, async () => {
      const r = await sky.removeChat(id);
      if (r?.mine) clearLog();
      if (r) await loadChats();
    }));
    return li;
  }));
  $('chats-empty').textContent = chatList.length ? '' : t($('chat-query').value ? 'noHits' : 'noChats');
}
function clearLog() { $('log').replaceChildren(); reply = null; welcome(); }
async function showChat(id) {
  const c = await sky.openChat(id);
  if (!c) return loadChats();
  $('log').replaceChildren(); reply = null;
  for (const l of c.lines) { const p = addLine(l.kind === 'action' ? 'note' : l.kind, l.kind === 'action' ? t(`a_${l.name}`, l.label) : l.text); if (l.by) p.dataset.by = whoAnswered(l.by); }
  chatNow = id;
  tuck();
  await openTalk();
  renderChats(); scrollLog();
}
$('new-chat').addEventListener('click', () => { sky.newChat(); chatNow = null; clearLog(); tuck(); openTalk(); renderChats(); $('type').focus(); });
$('find-chat').addEventListener('click', () => {
  if ($('app').classList.contains('rail')) setRail(false, !narrow.matches);
  const show = $('chat-query').hidden;
  $('chat-query').hidden = !show; $('find-chat').setAttribute('aria-expanded', String(show));
  if (show) $('chat-query').focus(); else if ($('chat-query').value) { $('chat-query').value = ''; loadChats(); }
});
$('chat-query').addEventListener('input', loadChats);
sky.onEvent(({ type, data }) => {
  if (type === 'chats') { if (data.current) chatNow = data.current; loadChats(); }
  else if (type === 'config') renderSide();
});
