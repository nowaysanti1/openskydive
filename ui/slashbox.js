'use strict';
/* Lista que se abre ao escrever "/" na caixa de texto */
let options = [], picked = 0;
const english = () => config.language === 'en';
const slashOpen = () => !$('slash').hidden;
function closeSlash() { $('slash').hidden = true; options = []; $('type').setAttribute('aria-expanded', 'false'); $('type').removeAttribute('aria-activedescendant'); }
function renderSlash() {
  const m = /^\/(\S*)(\s*)$/.exec($('type').value);
  if (!m) return closeSlash();
  const l = english() ? 'en' : 'pt', exact = m[2] && findFeature(m[1]);
  // Nome completo e um espaço: mostra exemplos. Antes disso, os comandos.
  options = m[2] ? (exact?.slash[l] || []).filter((s) => / /.test(s)).map((s) => ({ name: s, text: '', value: s, run: false }))
    : matchFeatures(m[1], english()).map((f) => { const more = f.slash[l].some((s) => / /.test(s)); return { name: `/${cmdName(f, english())}`, text: f.desc[l], value: `/${cmdName(f, english())}${more ? ' ' : ''}`, run: !more }; });
  if (!options.length) return closeSlash();
  picked = Math.min(picked, options.length - 1);
  $('slash').replaceChildren(...options.map((o, i) => {
    const li = document.createElement('li'), b = document.createElement('b'), s = document.createElement('span');
    li.id = `slash-${i}`; li.setAttribute('role', 'option'); li.setAttribute('aria-selected', String(i === picked));
    b.textContent = o.name; s.textContent = o.text; li.append(b, s);
    li.addEventListener('pointerdown', (e) => { e.preventDefault(); picked = i; pickSlash(); });
    li.addEventListener('pointermove', () => { if (picked !== i) { picked = i; markSlash(); } });
    return li;
  }));
  $('slash').hidden = false; $('type').setAttribute('aria-expanded', 'true'); markSlash();
}
function markSlash() {
  [...$('slash').children].forEach((li, i) => li.setAttribute('aria-selected', String(i === picked)));
  $('type').setAttribute('aria-activedescendant', `slash-${picked}`);
  $('slash').children[picked]?.scrollIntoView({ block: 'nearest' });
}
function pickSlash() {
  const o = options[picked];
  if (!o) return;
  $('type').value = o.value; picked = 0; $('type').focus();
  if (o.run) { closeSlash(); $('type-form').requestSubmit(); } else renderSlash();
}
$('type').addEventListener('input', () => { picked = 0; renderSlash(); });
$('type').addEventListener('focus', renderSlash);
$('type').addEventListener('blur', closeSlash);
$('type').addEventListener('keydown', (e) => {
  if (!slashOpen()) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { picked = (picked + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length; markSlash(); }
  else if (e.key === 'Escape') { e.stopPropagation(); closeSlash(); }
  else if (e.key === 'Tab' && !e.shiftKey) pickSlash();
  else if (e.key === 'Enter') {
    // Já escolheu o comando e carrega outra vez em Enter sem escolher um exemplo: envia, e a resposta explica.
    if (/\s$/.test($('type').value) && picked === 0) { closeSlash(); return; }
    pickSlash();
  } else return;
  e.preventDefault();
});
$('type-form').addEventListener('submit', closeSlash);

/* ---------- página "O que posso dizer", feita da mesma lista ---------- */
function openHelp() {
  leaveTalk(); stopMicTest();
  showPage('help');
  tuck(); renderChats(); renderHelp(); $('help').scrollTop = 0;
}
function renderHelp() {
  if ($('help').hidden) return;
  const l = english() ? 'en' : 'pt';
  $('help-list').replaceChildren(...FEATURES.map((f) => {
    const box = make('section', { className: 'topic' }, make('h2', { textContent: f.title[l] }), make('p', { className: 'hint', textContent: `${f.desc[l]}.` }));
    if (f.say[l].length) box.append(make('p', { textContent: f.say[l].map((s) => `“${s}”`).join(' · ') }));
    if (f.cmd) box.append(make('div', { className: 'try' }, ...f.slash[l].map((s) => {
      const b = make('button', { type: 'button', className: 'secondary', textContent: s });
      b.dataset.tip = 'tip_tryIt';
      b.addEventListener('click', async () => { openTalk(); $('type').value = s; $('type').focus(); closeSlash(); });
      return b;
    })));
    const notes = [f.plugin && t('needsPlugin', t(`pl_${f.plugin}`)), f.perm && t('allowedIn', t(`p_${f.perm}`))].filter(Boolean);
    if (notes.length) box.append(make('p', { className: 'hint', textContent: notes.join(' ') }));
    return box;
  }));
  labelTips();
}
$('open-help').addEventListener('click', openHelp);
$('help-back').addEventListener('click', () => openTalk());
