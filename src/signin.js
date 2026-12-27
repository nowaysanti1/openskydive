'use strict';
// Entrar com o Google ou o GitHub, sempre no browser da pessoa e nunca numa janela da app. Serve só para saber que conta é: nenhuma autorização fica guardada.
const crypto = require('node:crypto'), http = require('node:http');
const github = require('./github');
// O número da app no Google é público, não é um segredo. O Google só entrega a resposta a estes endereços deste PC, registados lá. Vazio: o botão fica desligado, com a razão.
// Pede-se só o cartão de identidade assinado, e não um código para trocar: a troca exigia um segredo, e um segredo dentro da app deixava de o ser.
const GOOGLE = { client: '820755580323-sircrhgtbhlikgb7ppq170niupfgcru0.apps.googleusercontent.com', ports: [47821, 47822, 47823] };
const fail = (code) => Object.assign(new Error(code), { code }), random = () => crypto.randomBytes(32).toString('base64url');
const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const part = (s) => JSON.parse(Buffer.from(String(s), 'base64url').toString('utf8'));
// Confirma que o cartão de identidade foi assinado pelo Google, para esta app, agora e para este pedido.
async function readIdToken(token, { ask, client, nonce, now }) {
  const [h, b, s, more] = String(token || '').split('.'); if (!s || more) throw fail('google'); let head, me; try { head = part(h); me = part(b); } catch { throw fail('google'); }
  const { keys } = await (await ask('https://www.googleapis.com/oauth2/v3/certs')).json(), jwk = (keys || []).find((k) => k.kid === head.kid && k.kty === 'RSA');
  if (head.alg !== 'RS256' || !jwk || !crypto.verify('RSA-SHA256', Buffer.from(`${h}.${b}`), crypto.createPublicKey({ key: jwk, format: 'jwk' }), Buffer.from(s, 'base64url'))) throw fail('google');
  const t = now() / 1000; if (!['https://accounts.google.com', 'accounts.google.com'].includes(me.iss) || me.aud !== client || !same(me.nonce, nonce) || !(me.exp > t - 60) || !(me.iat < t + 300) || !/^[\x21-\x7e]{1,255}$/.test(me.sub || '')) throw fail('google');
  return { provider: 'google', id: me.sub, email: me.email_verified === true ? github.clean(me.email).toLowerCase() : '', name: github.clean(me.name).slice(0, 30) };
}
const page = (en, ok) => `<!doctype html><meta charset="utf-8"><title>OpenSkydive</title><body style="font:20px/1.5 Segoe UI,sans-serif;background:#101a2c;color:#e9eff8;display:grid;place-items:center;height:90vh"><p>${ok ? (en ? 'Done. You can close this tab and go back to OpenSkydive.' : 'Já está. Podes fechar este separador e voltar ao OpenSkydive.') : (en ? 'It didn’t work. Go back to OpenSkydive and try again.' : 'Não resultou. Volta ao OpenSkydive e tenta outra vez.')}</p>`;

class SignIn {
  constructor({ open, copy = () => {}, changed = () => {}, en = () => false, now = Date.now, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), fetch = (...a) => globalThis.fetch(...a), wait = 300_000 }) { Object.assign(this, { open, copy, changed, en, now, sleep, fetch, wait }); this.run = null; }
  get google() { return !!GOOGLE.client; }
  view() { return { provider: this.run?.provider || '', code: this.run?.code || '' }; }
  ask = (url, { form, token } = {}) => this.fetch(url, { method: form ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(15_000), ...(form ? { body: new URLSearchParams(form) } : {}), headers: { accept: 'application/json', 'user-agent': 'OpenSkydive', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  // Devolve { provider, id, email, name }. Um pedido novo, ou desistir, acaba com o anterior.
  async start(provider) {
    this.cancel(); if (provider === 'google' && !this.google) throw fail('nogoogle'); if (!['google', 'github'].includes(provider)) throw fail('other');
    const run = this.run = { provider, code: '', ctl: new AbortController() }, alive = () => this.run === run; this.changed();
    try { const r = await (provider === 'google' ? this.viaGoogle(run) : this.viaGithub(run, alive)); if (!alive() || !r) throw fail('canceled'); return r; }
    catch (e) { throw !alive() ? fail('canceled') : ['denied', 'expired', 'google', 'googleport', 'canceled'].includes(e.code) ? e : fail('net'); }
    finally { if (alive()) { this.run = null; this.changed(); } }
  }
  cancel() { const r = this.run; this.run = null; if (r) { r.ctl.abort(); this.changed(); } }
  async viaGithub(run, alive) {
    const d = await github.begin(this.ask); if (!alive()) return null; run.code = d.user_code; this.changed();
    const u = await github.finish(this.ask, d, { sleep: this.sleep, now: this.now, alive }); return u && { provider: 'github', id: String(u.id), email: '', name: u.login };
  }
  openGithub() { if (this.run?.code) { this.copy(this.run.code); this.open(github.PAGE); } }
  async viaGoogle(run) {
    const state = random(), nonce = random(), client = GOOGLE.client, server = http.createServer(); let back;
    try {
      for (const port of GOOGLE.ports) if (await new Promise((ok) => { server.once('error', () => ok(false)); server.listen({ port, host: '127.0.0.1', exclusive: true }, () => ok(true)); })) { back = `http://127.0.0.1:${port}`; break; }
      if (!back) throw fail('googleport'); if (run.ctl.signal.aborted) throw fail('canceled');
      const token = await new Promise((ok, no) => {
        const clock = setTimeout(() => no(fail('expired')), this.wait); run.ctl.signal.addEventListener('abort', () => { clearTimeout(clock); no(fail('canceled')); }, { once: true }); server.on('error', no);
        server.on('request', async (req, res) => {
          const end = (good) => res.writeHead(good ? 200 : 400, { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'", 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', connection: 'close' }).end(page(this.en(), good));
          try {
            if (req.method !== 'POST' || req.url !== '/' || req.headers.host !== new URL(back).host) return end(false); // outra página ou programa a bater à porta: não conta
            let body = ''; for await (const c of req) { body += c; if (body.length > 20_000) { req.destroy(); return; } }
            const q = new URLSearchParams(body); if (!same(q.get('state'), state)) return end(false);
            clearTimeout(clock); const t = q.get('id_token'); end(!!t); if (t) ok(t); else no(fail(q.get('error') === 'access_denied' ? 'denied' : 'google'));
          } catch { req.destroy(); }
        });
        this.open(`https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams({ client_id: client, redirect_uri: back, response_type: 'id_token', response_mode: 'form_post', scope: 'openid email profile', state, nonce, prompt: 'select_account' })}`);
      });
      return await readIdToken(token, { ask: this.ask, client, nonce, now: this.now });
    } finally { server.close(); server.closeIdleConnections(); }
  }
}
module.exports = { SignIn, GOOGLE };
