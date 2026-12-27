'use strict';
const $ = (id) => document.getElementById(id), all = (q) => [...document.querySelectorAll(q)];
let words = LOGIN.pt, info = null, busy = false, clock = null, from = null, back = 'enter', linking = false; // from: conta Google ou GitHub já confirmada
const t = (k, a = '') => (words[k] ?? k).replace('{0}', a);
const PAGES = ['enter', 'create', 'recover', 'wait', 'fresh'];
const wipe = () => { for (const i of all('input[type=password], #code')) i.value = ''; };
const label = () => from.email || from.name || (from.provider === 'google' ? 'Google' : 'GitHub');
function page(id, focus) {
  wipe(); clearInterval(clock); for (const e of all('.result')) e.textContent = ''; for (const b of all('.primary')) b.disabled = b.id === 'go3'; for (const p of PAGES) $(`p-${p}`).hidden = p !== id; scrollTo(0, 0);
  if (id === 'enter') { $('social').hidden = linking; ready(); $('enter-title').textContent = linking ? t('lgLink', label()) : t('lgEnterTitle'); $('not-now').hidden = !linking; for (const b of all('#p-enter [data-go]')) b.hidden = linking && b.dataset.go === 'create'; }
  if (id === 'create') {
    const social = !!from; $('create-why').textContent = t(info.data && !info.count ? 'lgWhyData' : info.count ? 'lgWhyMore' : 'lgWhyFirst'); $('create-social').hidden = $('c-secret').hidden = social; $('from').hidden = !social;
    if (social) { $('from').textContent = `${t('lgFrom', label())}${from.known ? ` ${t('lgFromKnown')}` : ''}`; $('c-name').value = from.name || ''; $('c-email').value = from.email || ''; }
    $('c-join').hidden = !social || !info.count; $('c-bring-row').hidden = !info.data || !info.count; $('c-back').hidden = !social && !info.count;
  }
  (focus ? $(focus) : $(`p-${id}`).querySelector('input:not([type=checkbox]), button:not([hidden])'))?.focus();
}
// Espera entre tentativas: conta para trás à vista e só depois deixa continuar.
function hold(where, button, seconds, before = '') {
  clearInterval(clock); const until = Date.now() + seconds * 1000, show = () => { const s = Math.ceil((until - Date.now()) / 1000); $(button).disabled = s > 0; $(where).textContent = s > 0 ? `${before} ${t('x_wait', s)}`.trim() : before; if (s <= 0) clearInterval(clock); };
  show(); if (seconds > 0) clock = setInterval(show, 250);
}
async function run(where, button, fn) {
  if (busy) return null; busy = true; $(button).disabled = true; $(where).className = 'result'; $(where).textContent = t('x_busy');
  const r = await fn().catch(() => ({ ok: false, code: 'other' })); busy = false; $(where).className = 'result bad'; if (r.ok) return r;
  hold(where, button, r.wait || 0, r.code === 'wait' ? '' : t(r.code === 'wrong' && button === 'go2' ? 'x_wrongCode' : `x_${r.code}`)); return null;
}
const bad = (where, code) => { $(where).className = 'result bad'; $(where).textContent = t(`x_${code}`); };
// Login automático: com a caixa marcada e a chave neste PC, Entrar chega. Quem escrever outro email entra com esse.
const canAuto = () => $('keep').checked && !linking && info.autos.length > 0;
function ready() { const on = canAuto(); $('keep-ready').hidden = !on; $('which').hidden = !on || info.autos.length < 2; $('email').placeholder = on ? info.autos.find((a) => a.id === $('auto-who').value)?.hint || '' : ''; $('password').placeholder = on ? '••••••••' : ''; }
$('keep').addEventListener('change', () => { ready(); $('error').textContent = ''; $(canAuto() ? 'go' : 'email').focus(); }); $('auto-who').addEventListener('change', ready);
$('enter').addEventListener('submit', async (e) => { e.preventDefault(); const email = $('email').value, password = $('password').value; if (canAuto() && !email && !password) { await run('error', 'go', () => gate.auto($('auto-who').value)); return; } if (!email || !password) return bad('error', 'empty'); $('password').value = ''; if (!await run('error', 'go', () => gate.login({ email, password, auto: $('keep').checked, link: linking }))) $('password').focus(); });
$('create').addEventListener('submit', async (e) => {
  e.preventDefault(); const social = !!from; if (!social && $('c-pass').value !== $('c-pass2').value) return bad('error3', 'same'); if (!$('c-ok').checked) return bad('error3', 'understood');
  const r = await run('error3', 'go4', () => gate.create({ name: $('c-name').value, email: $('c-email').value, password: $('c-pass').value, social, auto: $('c-keep').checked, bring: $('c-bring').checked })); if (r) code(r);
});
$('recover').addEventListener('submit', async (e) => { e.preventDefault(); if ($('new1').value !== $('new2').value) return bad('error2', 'same'); const r = await run('error2', 'go2', () => gate.recover({ email: $('r-email').value, code: $('code').value, password: $('new1').value, auto: $('keep').checked })); if (r) code(r); });
function code(r) { page('fresh', 'new-code'); $('new-code').textContent = r.code; $('saved').checked = false; $('fresh-note').textContent = r.bad ? t('lgSome', r.bad) : r.bring ? t('lgBrought') : ''; $('new-code').focus(); }
$('fresh').addEventListener('submit', (e) => { e.preventDefault(); if ($('saved').checked) gate.enter(); });
$('saved').addEventListener('change', (e) => { $('go3').disabled = !e.target.checked; });
$('copy').addEventListener('click', async () => { await gate.copy(); $('copy').textContent = t('lgCopied'); });
for (const b of all('[data-go]')) b.addEventListener('click', () => { if (busy) return; if (b.dataset.go !== 'recover') { if (from) gate.stop(); from = null; linking = false; } page(b.dataset.go === 'enter' && !info.count ? 'create' : b.dataset.go); });
$('not-now').addEventListener('click', () => { gate.stop(); from = null; linking = false; page('enter'); });
$('c-join').addEventListener('click', () => { linking = true; page('enter', 'email'); if (from.email) $('email').value = from.email; });
// Google e GitHub: a pessoa entra no browser dela, e a app espera aqui.
for (const b of all('[data-provider]')) b.addEventListener('click', async () => {
  if (busy) return; const provider = b.dataset.provider; back = info.count ? 'enter' : 'create'; from = null; linking = false; page('wait'); waitFor({ provider, code: '' });
  const r = await gate.social(provider).catch(() => ({ ok: false, code: 'other' })); if (r.ok && r.fresh) { from = r; return page('create', 'c-name'); }
  if (!r.ok) { page(back); if (r.code !== 'canceled') bad(back === 'enter' ? 'error' : 'error3', r.code); }
});
function waitFor({ provider, code }) { const hub = provider === 'github'; $('wait-title').textContent = t(hub ? 'lgWaitGithub' : 'lgWaitGoogle'); $('wait-text').textContent = t(hub ? (code ? 'lgWaitGithubText' : 'lgWaitStart') : 'lgWaitGoogleText'); $('device').textContent = code; $('device').hidden = $('device-open').hidden = !code; }
$('device-open').addEventListener('click', () => gate.github()); $('wait-stop').addEventListener('click', () => gate.stop());
// Alarmes com a página fechada à chave: toca, sem dizer de que é.
let bell = null; const quiet = () => { clearInterval(bell?.clock); bell?.ctx.close(); bell = null; $('alarm').hidden = true; };
function ring({ loud, reminder }) {
  quiet(); $('alarm').hidden = false; $('alarm').firstElementChild.textContent = t(reminder ? 'lgReminder' : 'lgAlarm'); const ctx = new AudioContext(); let left = loud ? 30 : 1;
  const chime = () => { [880, 1109, 1319].forEach((f, i) => { const o = ctx.createOscillator(), g = ctx.createGain(), at = ctx.currentTime + i * 0.18; o.frequency.value = f; g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.25, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.5); o.connect(g).connect(ctx.destination); o.start(at); o.stop(at + 0.55); }); if (--left <= 0) clearInterval(bell?.clock); };
  bell = { ctx, clock: setInterval(chime, 2000) }; chime();
}
$('alarm-stop').addEventListener('click', quiet);
gate.on((name, v) => { if (name === 'ring') ring(v); else if (name === 'social' && v.provider && !$('p-wait').hidden) waitFor(v); });
gate.info().then((v) => {
  info = v; words = LOGIN[v.lang] || LOGIN.pt; document.documentElement.lang = v.lang; for (const el of all('[data-t]')) el.textContent = t(el.dataset.t);
  for (const b of all('[data-provider=google]')) b.disabled = !v.google; $('no-google').hidden = $('no-google2').hidden = v.google; if (v.full) for (const b of all('[data-go=create]')) b.hidden = true;
  $('auto-who').replaceChildren(...v.autos.map((x) => new Option(x.hint, x.id))); $('keep').checked = v.autos.length > 0 || !v.count;
  page(v.count ? 'enter' : 'create', v.autos.length ? 'go' : v.count ? 'email' : 'c-name');
});
