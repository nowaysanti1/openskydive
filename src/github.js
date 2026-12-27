'use strict';
// Entrar com o GitHub no browser, com um código. Não se pede acesso a nada: a autorização serve uma vez, para saber que conta é, e deita-se fora.
const CLIENT = 'Ov23liDWyuGziWDy4YDc'; // público: identifica a app no GitHub, não é um segredo
const PAGE = 'https://github.com/login/device';
const clean = (s) => String(s ?? '').replace(/[\p{C}<>]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 40);
const isId = (n) => Number.isSafeInteger(n) && n > 0;
const fail = (code) => Object.assign(new Error(code), { code });
async function begin(ask) {
  const d = await (await ask('https://github.com/login/device/code', { form: { client_id: CLIENT } })).json();
  if (!/^[A-Z0-9-]{6,12}$/i.test(d.user_code || '') || !d.device_code) throw fail('net');
  return d;
}
// Devolve { id, login }, ou null se entretanto desistiram.
async function finish(ask, d, { sleep, now, alive }) {
  let gap = Math.max(5, Number(d.interval) || 5); const end = now() + (Number(d.expires_in) || 900) * 1000;
  for (;;) {
    await sleep(gap * 1000);
    if (!alive()) return null;
    if (now() > end) throw fail('expired');
    let r;
    try { r = await (await ask('https://github.com/login/oauth/access_token', { form: { client_id: CLIENT, device_code: d.device_code, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' } })).json(); }
    catch { continue; } // a internet pode falhar um instante
    if (!alive()) return null;
    if (r.error === 'authorization_pending') continue;
    if (r.error === 'slow_down') { gap = Math.max(gap + 5, Number(r.interval) || 0); continue; }
    if (!r.access_token) throw fail(r.error === 'access_denied' ? 'denied' : r.error === 'expired_token' ? 'expired' : 'net');
    const u = await (await ask('https://api.github.com/user', { token: r.access_token })).json(); // e a autorização acaba aqui
    if (!alive()) return null;
    if (!isId(u.id) || !u.login) throw fail('net');
    return { id: u.id, login: clean(u.login) };
  }
}
module.exports = { CLIENT, PAGE, begin, finish, clean, isId };
