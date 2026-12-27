'use strict';
// Google e GitHub de mentira para os testes: respondem como os verdadeiros, sem sair deste PC.
const crypto = require('node:crypto'), http = require('node:http');
const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 }), b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url'), json = (o) => new Response(JSON.stringify(o));
const CLIENT = 'app-de-teste.apps.googleusercontent.com';
const card = (nonce) => { const now = Date.now() / 1000, body = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64({ iss: 'https://accounts.google.com', aud: CLIENT, sub: '10769150350006150715', email: 'google.inventada@gmail.com', email_verified: true, name: 'Pessoa Google', nonce, iat: now, exp: now + 3600 })}`; return `${body}.${crypto.sign('RSA-SHA256', Buffer.from(body), privateKey).toString('base64url')}`; };
// A pessoa a escolher a conta no browser, que depois envia a resposta à app.
function open(url) { if (!url.startsWith('https://accounts.google.com/')) return; const q = Object.fromEntries(new URL(url).searchParams), r = http.request(q.redirect_uri, { method: 'POST', agent: false, headers: { 'content-type': 'application/x-www-form-urlencoded' } }, (x) => x.resume()); r.on('error', () => {}); r.end(String(new URLSearchParams({ state: q.state, id_token: card(q.nonce) }))); }
function answer(url) {
  if (url.endsWith('/device/code')) return json({ user_code: 'ABCD-1234', device_code: 'd', interval: 5, expires_in: 900 });
  if (url === 'https://github.com/login/oauth/access_token') return json({ access_token: 'deitar-fora-gh' });
  if (url === 'https://api.github.com/user') return json({ id: 4242, login: 'pessoa-inventada' });
  if (url.endsWith('/oauth2/v3/certs')) return json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
  return null;
}
module.exports = { CLIENT, open, answer };
