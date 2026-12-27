'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), crypto = require('node:crypto');
const { Updates, readRelease, newer, notesOf } = require('../src/updates'), { diagnostics, friendly } = require('../src/diagnostics');
const REPO = 'dono/app', BYTES = crypto.randomBytes(1_200_000), SHA = crypto.createHash('sha256').update(BYTES).digest('hex');
const release = (o = {}, a = {}) => ({ tag_name: 'v1.30.0', body: '## Novo\n- **Coisa** boa [aqui](http://x)\n\nSHA-256: ' + SHA, assets: [{ name: 'OpenSkyDive_Setup_1.30.0.exe', size: BYTES.length, digest: `sha256:${SHA}`, browser_download_url: `https://github.com/${REPO}/releases/download/v1.30.0/OpenSkyDive_Setup_1.30.0.exe`, ...a }], ...o });
function rig(t, { rel = release(), bytes = BYTES, url = '', status = 200, version = '1.21.0' } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-up-')), asked = [], states = []; let last = 0; t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const u = new Updates({ version, dir, repo: REPO, last: () => last, setLast: (v) => { last = v; }, now: () => 1e12, changed: (v) => { if (states.at(-1) !== v.state) states.push(v.state); },
    fetch: async (x, o) => { asked.push([x, o]); if (status === 'off') throw new TypeError('fetch failed'); if (x.includes('api.github.com')) return new Response(JSON.stringify(rel), { status }); return { ok: true, url, body: (async function* () { for (let i = 0; i < bytes.length; i += 65536) { if (o.signal.aborted) throw new Error('aborted'); yield bytes.subarray(i, i + 65536); } })() }; } });
  return { u, dir, asked, states };
}
test('atualizações: compara versões e só aceita um instalador do sítio certo', () => {
  assert.ok(newer('1.10.0', '1.9.9') && newer('v2.0.0', '1.99.0') && !newer('1.8.1', '1.21.0') && !newer('1.21.0', '1.21.0') && !newer('x', '1.0.0')); assert.equal(readRelease(release(), REPO).sha, SHA); assert.equal(notesOf(release().body), 'Novo\n• Coisa boa aqui');
  for (const r of [release({ draft: true }), release({ prerelease: true }), release({ tag_name: 'nightly' }), release({ assets: [] }), release({}, { name: 'OpenSkyDive_Setup_1.31.0.exe' }), release({}, { browser_download_url: 'https://mau.example/OpenSkyDive_Setup_1.30.0.exe' }), release({}, { size: 5 }), null]) assert.equal(readRelease(r, REPO), null);
});
test('atualizações: procurar nunca descarrega; descarregar confere tudo', async (t) => {
  const { u, asked, states, dir } = rig(t); assert.ok(u.due); await u.check(); assert.equal(asked.length, 1); assert.ok(!u.due); assert.equal(u.view().next.version, '1.30.0'); assert.ok(!('sha' in u.view().next)); assert.deepEqual(Object.keys(asked[0][1].headers), ['accept', 'user-agent']); assert.equal(await u.file(), null);
  await u.download(); assert.deepEqual(states, ['checking', 'found', 'downloading', 'ready']); const f = await u.file(); assert.ok(fs.readFileSync(f).equals(BYTES)); fs.appendFileSync(f, 'x'); assert.equal(await u.file(), null, 'mexido depois de descarregado'); assert.equal(u.view().code, 'bad'); assert.ok(!fs.existsSync(path.join(dir, 'updates')));
});
test('atualizações: estragado, desviado, sem soma, sem internet ou cancelado não instala', async (t) => {
  for (const [o, code] of [[{ bytes: Buffer.concat([BYTES.subarray(0, -1), Buffer.from([1 ^ BYTES.at(-1)])]) }, 'bad'], [{ bytes: BYTES.subarray(5) }, 'bad'], [{ bytes: Buffer.concat([BYTES, BYTES]) }, 'bad'], [{ url: 'https://mau.example/x' }, 'bad'], [{ rel: release({ body: '' }, { digest: null }) }, 'nosum']]) { const { u, dir } = rig(t, o); await u.check(); await u.download(); assert.equal(u.view().code, code); assert.equal(await u.file(), null); assert.ok(!fs.existsSync(path.join(dir, 'updates'))); }
  const a = rig(t, { status: 'off' }); await a.u.check(); assert.equal(a.u.view().code, 'network'); assert.ok(a.u.due, 'volta a tentar mais tarde'); const b = rig(t, { status: 403 }); await b.u.check(); assert.equal(b.u.view().code, 'busy'); const c = rig(t, { version: '1.30.0' }); await c.u.check(); assert.equal(c.u.view().state, 'none');
  const d = rig(t); await d.u.check(); const p = d.u.download(); d.u.cancel(); await p; assert.equal(d.u.view().state, 'found');
});
test('diagnóstico: só o que está na lista, mesmo que os dados tragam coisas pessoais', () => {
  const S = 'SEGREDO', s = diagnostics({ version: '1.21.0', windows: '10.0.26100', ram: 8 * 2 ** 30, free: 2 ** 30, cores: 4, online: true, voices: 3, state: { mic: true }, ready: { provider: true }, now: 1e12, errors: [{ code: 'network', at: 1e12 - 180_000, detail: S }, { code: `C:\\Users\\${S}`, at: 1 }], config: { language: S, provider: S, wakeCustom: S, micId: S, keys: { groq: S }, userName: S, callExtra: [S], fileFolders: [S], mcp: [{ name: S }], voiceNames: { pt: S }, permissions: { mail: 'ask', [`${S} x`]: 'auto', web: S } } });
  assert.ok(!s.includes(S), s); for (const x of ['1.21.0', '10.0.26100', '8.0 GB', 'mail=ask', 'network há 3 min', 'próprio escolhido: sim']) assert.ok(s.includes(x), x);
});
test('erros: os do Windows passam a palavras', () => { for (const [d, c] of [["ENOSPC: no space left on device, write", 'nospace'], ["EPERM: operation not permitted, open 'x'", 'noaccess'], ['fetch failed', 'network'], ['qualquer coisa', null], [undefined, null]]) assert.equal(friendly(d), c); });
