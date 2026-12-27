'use strict';
/* ---------- conta local com cofre ---------- */
let account = null, freshCode = '', importName = '';
const pass = (id) => { const v = $(id).value; $(id).value = ''; return v; };
const accSay = (text, kind = '') => { $('acc-result').textContent = text; $('acc-result').className = `result ${kind}`; };
const accError = (r) => accSay(r.code === 'wait' ? t('acc_wait', r.wait) : STRINGS.pt[`acc_${r.code}`] ? t(`acc_${r.code}`) : errorText(r), 'bad');
// Uma palavra-passe escrita não fica à espera noutra página.
function forgetTyped() { for (const i of document.querySelectorAll('#pane-account input[type=password]')) i.value = ''; }
async function acc(action, v) { const r = await sky.account(action, v).catch(() => ({ ok: false, code: 'other' })); if (r?.view) account = r.view; return r; }
async function renderAccount(load = false) {
  if (load || !account) { const r = await acc('view'); if (!r?.view) return; } const a = account, me = a.me; if (!config) return;
  $('acc-me').hidden = !me; $('acc-code').hidden = !freshCode; $('side').inert = !!freshCode; $('acc-code-text').textContent = freshCode;
  if (me) {
    $('acc-who').textContent = me.name; $('acc-mail').textContent = me.email; $('acc-auto').checked = me.auto; $('acc-out').textContent = t('accOut'); $('acc-left').hidden = !a.left;
    $('acc-change-title').textContent = t(me.nopass ? 'accSetPass' : 'accChange'); $('acc-change-save').textContent = t(me.nopass ? 'accSetPass' : 'accChange'); for (const l of document.querySelectorAll('.acc-proof')) l.textContent = t(me.nopass ? 'accCode' : 'accOld');
    for (const p of ['google', 'github']) { const l = me.links.find((x) => x.provider === p), off = p === 'google' && !a.google && !l; $(`link-${p}`).textContent = t(l ? 'accUnlink' : 'accLink'); $(`link-${p}`).disabled = off || !!a.signing?.provider; $(`link-${p}-who`).textContent = l ? l.label : off ? t('acc_nogoogle') : ''; }
    const s = a.signing; $('link-wait').hidden = !s?.provider; if (s?.provider) { $('link-text').textContent = t(s.provider === 'google' ? 'lnkGoogle' : s.code ? 'lnkGithub' : 'godStarting'); $('link-code').textContent = s.code; $('link-code').hidden = $('link-open').hidden = !s.code; }
  }
  $('imp-form').hidden = !importName; $('imp-name').textContent = importName;
}
sky.onEvent(({ type, data }) => { if (type === 'signin' && account) { account.signing = data; renderAccount(); } });
for (const p of ['google', 'github']) $(`link-${p}`).addEventListener('click', async () => { const has = account.me.links.some((l) => l.provider === p); accSay(''); const r = await acc(has ? 'unlink' : 'link', { provider: p }); if (r.ok) accSay(t(has ? 'accUnlinked' : 'accLinked'), 'ok'); else if (r.code !== 'canceled') accError(r); renderAccount(); });
$('link-open').addEventListener('click', () => acc('link-open')); $('link-stop').addEventListener('click', () => acc('link-stop'));
$('acc-auto').addEventListener('change', async (e) => { const r = await acc('auto', { on: e.target.checked }); if (!r.ok) accError(r); renderAccount(); });
$('acc-left-bring').addEventListener('click', async () => { accSay(t('accWorking')); const r = await acc('bring-left'); if (!r.ok) return accError(r); const n = r.n; accSay([Object.values(n).some(Boolean) ? t('impDone', n.chats, n.notes, n.reminders) : t('accLeftSame'), n.keys ? t('impKeys', n.keys) : ''].filter(Boolean).join(' '), 'ok'); if (r.config) config = r.config; loadChats(); renderSetup(); renderAccount(); });
// Aparece uma só vez. Só deixa seguir depois de a pessoa dizer que o guardou.
function showCode(code) { freshCode = code; $('acc-saved').checked = false; $('acc-done').disabled = true; $('acc-copy').textContent = t('accCopy'); renderAccount(); $('acc-code-text').focus(); }
$('acc-saved').addEventListener('change', (e) => { $('acc-done').disabled = !e.target.checked; });
$('acc-copy').addEventListener('click', async () => { await acc('copy', freshCode); $('acc-copy').textContent = t('accCopied'); });
$('acc-done').addEventListener('click', async () => { freshCode = ''; $('acc-code-text').textContent = ''; accSay(t('accChanged'), 'ok'); renderAccount(); });
$('acc-out').addEventListener('click', () => acc('out'));
$('acc-edit').addEventListener('submit', async (e) => { e.preventDefault(); const r = await acc('edit', { name: $('acc-name2').value || account.me.name, email: $('acc-email2').value || account.me.email }); if (!r.ok) return accError(r); $('acc-name2').value = $('acc-email2').value = ''; accSay(t('accSaved'), 'ok'); renderAccount(); });
$('acc-change').addEventListener('submit', async (e) => { e.preventDefault(); if ($('acc-new').value !== $('acc-new2').value) return accSay(t('acc_same'), 'bad'); accSay(t('accWorking')); const next = $('acc-new').value, r = await acc('change', { password: pass('acc-old'), next }); if (!r.ok) return accError(r); $('acc-new').value = $('acc-new2').value = ''; accSay(''); showCode(r.code); });
$('acc-delete').addEventListener('submit', async (e) => { e.preventDefault(); const r = await acc('delete', { password: pass('acc-del-pass') }); if (!r.ok) return r.code === 'canceled' ? accSay('') : accError(r); });
$('acc-left-clear').addEventListener('click', async () => { const r = await acc('clear-left'); if (r.ok) accSay(t('accLeftGone'), 'ok'); renderAccount(); });
$('exp-form').addEventListener('submit', async (e) => { e.preventDefault(); if ($('exp-pass').value !== $('exp-pass2').value) return accSay(t('acc_same'), 'bad'); accSay(t('accWorking')); const r = await acc('export', { password: $('exp-pass').value, keys: $('exp-keys').checked, voices: $('exp-voices').checked }); if (!r.ok) return r.code === 'canceled' ? accSay('') : accError(r); $('exp-pass').value = $('exp-pass2').value = ''; accSay(t('expDone', r.file), 'ok'); });
$('imp-pick').addEventListener('click', async () => { const r = await acc('import-pick'); if (!r.ok) return r.code === 'canceled' ? null : accError(r); importName = r.file; accSay(''); renderAccount(); $('imp-pass').focus(); });
$('imp-form').addEventListener('submit', async (e) => {
  e.preventDefault(); accSay(t('accWorking')); const r = await acc('import', { password: pass('imp-pass'), settings: $('imp-settings').checked, keys: $('imp-keys').checked, voices: $('imp-voices').checked }); if (!r.ok) return accError(r.code === 'wrong' ? { code: 'impwrong' } : r);
  importName = ''; const n = r.n; accSay([Object.values(n).some(Boolean) ? t('impDone', n.chats, n.notes, n.reminders) : t('impNothing'), n.facts ? t('impFacts', n.facts) : '', n.keys ? t('impKeys', n.keys) : '', n.voices ? t('impVoices', n.voices) : '', r.mcp.length ? t('impMcp', r.mcp.join(', ')) : ''].filter(Boolean).join(' '), 'ok'); if (r.config) config = r.config; loadChats(); renderSetup(); renderAccount();
});
