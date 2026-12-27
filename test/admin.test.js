'use strict';
// GitHub simulado, com contas inventadas. Nunca usa a internet.
const test = require('node:test'), assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Admin, OWNER, parseList, listText } = require('../src/admin');
const { partyAt } = require('../ui/season');
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`x${s}`), decryptString: (b) => b.toString().slice(1) };
const DAY = 86_400_000;
function kit(t, { user = { id: 501, login: 'ritateste' }, replies = [], list = { admins: [{ id: 501, name: 'Rita' }] } } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-a-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const s = { user, replies: [...replies], list, online: true, asked: [], opened: [], copied: [], now: Date.UTC(2027, 0, 10) }, json = (o, status = 200) => new Response(JSON.stringify(o), { status });
  const fetch = async (url, o) => {
    s.asked.push([url, o]); if (!s.online) throw new TypeError('fetch failed');
    if (url.endsWith('/device/code')) return json({ device_code: 'segredo-do-codigo', user_code: 'ABCD-1234', verification_uri: 'https://mau.example/', interval: 5, expires_in: 900 });
    if (url.endsWith('/access_token')) return json(s.replies.shift() || { access_token: 'gho_segredo' });
    if (url === 'https://api.github.com/user') return json(s.user);
    if (url.includes('/contents/admins.json')) return s.list === null ? json({}, 404) : new Response(typeof s.list === 'string' ? s.list : JSON.stringify(s.list));
    if (url.endsWith('/users/ze-teste')) return json({ id: 777, login: 'ze-teste', type: 'User', created_at: '2020-02-02T00:00:00Z' });
    if (url.endsWith('/users/empresa')) return json({ id: 888, login: 'empresa', type: 'Organization' });
    return json({}, 404);
  };
  s.make = () => new Admin({ dir, safeStorage: safe, fetch, now: () => s.now, open: (u) => s.opened.push(u), copy: (x) => s.copied.push(x), sleep: async (ms) => { s.now += ms; } });
  s.dir = dir; s.admin = s.make();
  s.enter = async () => { await s.admin.signIn(); for (let i = 0; i < 200 && s.admin.login; i++) await new Promise((r) => setImmediate(r)); for (let i = 0; i < 20; i++) await new Promise((r) => setImmediate(r)); };
  return s;
}
test('entrar: espera, abranda quando o GitHub pede, e não guarda a autorização', async (t) => {
  const s = kit(t, { replies: [{ error: 'authorization_pending' }, { error: 'slow_down', interval: 10 }] }), t0 = s.now;
  await s.enter();
  assert.ok(s.admin.active); assert.ok(!s.admin.owner); assert.equal(s.admin.view().name, 'Rita'); assert.equal(s.now - t0, 20_000);
  for (const f of fs.readdirSync(s.dir)) assert.ok(!/gho_segredo|segredo-do-codigo/.test(fs.readFileSync(path.join(s.dir, f), 'utf8')));
  const first = s.asked[0][1].body; assert.equal(first.get('scope'), null); assert.equal(first.get('client_secret'), null);
  assert.ok(s.asked.filter(([, o]) => o.headers.authorization).every(([u]) => u === 'https://api.github.com/user'));
  assert.ok(s.make().active); // continua dentro depois de fechar a app
});
test('abre sempre a página oficial, digam o que disserem as respostas', async (t) => {
  const s = kit(t, { replies: Array(500).fill({ error: 'authorization_pending' }) }); s.admin.sleep = () => new Promise(() => {});
  await s.admin.signIn(); s.admin.openGithub(); assert.deepEqual(s.opened, ['https://github.com/login/device']); assert.deepEqual(s.copied, ['ABCD-1234']);
  s.admin.cancel(); assert.equal(s.admin.view().state, 'out');
});
test('recusar, deixar passar o prazo e ficar sem internet', async (t) => {
  let s = kit(t, { replies: [{ error: 'access_denied' }] }); await s.enter(); assert.equal(s.admin.view().error, 'denied'); assert.ok(!s.admin.active);
  s = kit(t, { replies: Array(500).fill({ error: 'authorization_pending' }) }); await s.enter(); assert.equal(s.admin.view().error, 'expired');
  s = kit(t); s.online = false; await s.enter(); assert.equal(s.admin.view().error, 'net');
});
test('vale o número da conta, não o nome', async (t) => {
  const fake = kit(t, { user: { id: 999, login: 'nowaysanti1' }, list: { owner: { id: 999, name: 'x' }, admins: [{ id: 501, name: 'nowaysanti1' }] } }); await fake.enter();
  assert.ok(!fake.admin.owner); assert.ok(!fake.admin.active); assert.equal((await fake.admin.find('ze-teste')).code, 'notowner'); assert.equal((await fake.admin.prepare({ remove: 501 })).code, 'notowner');
  const owner = kit(t, { user: { id: OWNER, login: 'outro-nome' }, list: null }); await owner.enter(); assert.ok(owner.admin.owner && owner.admin.active);
});
test('sem internet vale sete dias; tirar o cargo conta na verificação seguinte', async (t) => {
  const s = kit(t); await s.enter(); s.online = false;
  s.now += 6 * DAY; await s.admin.check(); assert.ok(s.admin.active); assert.equal(s.admin.view().error, 'check');
  s.now += 2 * DAY; assert.ok(!s.admin.active); s.now -= 30 * DAY; assert.ok(!s.admin.active); s.now += 30 * DAY; // relógio para trás não ajuda
  s.online = true; await s.admin.check(); assert.ok(s.admin.active);
  s.list = { admins: [] }; await s.admin.check(); assert.ok(!s.admin.active);
});
test('sem ninguém dentro não usa a internet', (t) => { const s = kit(t); for (let i = 0; i < 50; i++) { s.now += 3_600_000; s.admin.tick(); } assert.equal(s.asked.length, 0); });
test('lista estragada ou maliciosa', async (t) => {
  const l = parseList(JSON.stringify({ admins: [{ id: OWNER, name: 'x' }, { id: '5' }, { id: -1 }, { id: 5, name: '<b>a\u202e\n</b>'.repeat(30) }, { id: 5, name: 'repetida' }, null] }));
  assert.equal(l.admins.length, 1); assert.ok(l.admins[0].name.length <= 40 && !/[<>\n\u202e]/.test(l.admins[0].name)); assert.throws(() => parseList('{}'));
  const s = kit(t); await s.enter(); s.list = 'isto não é json'; await s.admin.check(); assert.ok(s.admin.active); // fica a última verificação boa
});
test('nomear: só o dono, com a pessoa de acordo, e sem apagar os outros', async (t) => {
  const s = kit(t, { user: { id: OWNER, login: 'dona-teste' }, list: { owner: { id: OWNER, name: 'Dona' }, admins: [{ id: 501, name: 'Rita' }] } }); await s.enter();
  assert.equal(s.admin.view().name, 'Dona');
  assert.equal((await s.admin.find('nome mau!')).code, 'badlogin'); assert.equal((await s.admin.find('../user')).code, 'badlogin'); assert.equal((await s.admin.find('ninguem')).code, 'nologin'); assert.equal((await s.admin.find('empresa')).code, 'nologin');
  assert.deepEqual(await s.admin.find('@ze-teste'), { ok: true, id: 777, login: 'ze-teste', since: '2020' });
  assert.equal((await s.admin.prepare({ add: { id: 777, name: 'Zé' } })).code, 'notagreed'); assert.equal(s.copied.length, 0);
  assert.ok((await s.admin.prepare({ add: { id: 777, name: 'Zé' }, agreed: true })).ok);
  assert.deepEqual(JSON.parse(s.copied[0]), { owner: { id: OWNER, name: 'Dona' }, admins: [{ id: 501, name: 'Rita' }, { id: 777, name: 'Zé' }] }); assert.match(s.opened[0], /^https:\/\/github\.com\/nowaysanti1\/openskydive\/edit\/main\/admins\.json$/);
  assert.equal((await s.admin.prepare({ remove: OWNER })).code, 'notlisted'); assert.equal((await s.admin.prepare({ add: { id: 501 }, agreed: true })).code, 'already');
  await s.admin.prepare({ remove: 501 }); assert.deepEqual(JSON.parse(s.copied[1]).admins, []);
  s.list = null; assert.ok((await s.admin.prepare({ add: { id: 777, name: 'Zé' }, agreed: true })).missing); assert.match(s.opened.at(-1), /\/new\/main\?filename=admins\.json$/);
});
test('o ficheiro do repositório está certo', () => { const text = fs.readFileSync(path.join(__dirname, '..', 'admins.json'), 'utf8'); assert.equal(JSON.parse(text).owner.id, OWNER); assert.ok(parseList(text)); assert.ok(parseList(listText({ owner: 'a', admins: [] }))); });
test('tema escolhido em qualquer data; sem modo deus manda o calendário', () => {
  const july = new Date(2027, 6, 1), xmas = new Date(2027, 11, 25);
  assert.equal(partyAt(july, {}, 'halloween').id, 'halloween'); assert.equal(partyAt(xmas, {}, 'easter').id, 'easter'); assert.equal(partyAt(xmas, {}, 'normal'), null);
  assert.equal(partyAt(july, { season: 'never' }, 'christmas').id, 'christmas'); assert.equal(partyAt(july, { seasonOff: 'god-christmas' }, 'christmas').on, false);
  assert.equal(partyAt(july, {}, 'auto'), null); assert.equal(partyAt(july, {}, 'constructor'), null);
});
