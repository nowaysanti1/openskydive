'use strict';
// Só contas inventadas, em pastas temporárias.
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { Accounts, vaultSafe, badPassword, cleanCode, newCode, derive, KDF } = require('../src/vault'), { writeAtomic, readSafe } = require('../src/atomic');
const win = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(`w${Buffer.from(s).toString('hex')}`), decryptString: (b) => { const s = b.toString(); if (s[0] !== 'w') throw new Error('x'); return Buffer.from(s.slice(1), 'hex').toString(); } };
const fast = { N: 2 ** 14, r: 8, p: 1 }, WHO = { name: 'Conta Teste', email: 'conta.inventada@gmail.com', password: 'guarda-chuva azul 7' };
function rig(t) { const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-vault-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); let at = 1e12; const make = () => new Accounts({ dir, safe: win, kdf: fast, now: () => at }); return { dir, make, pass: (s) => { at += s * 1000; } }; }
const code = (p) => p.then(() => 'ok', (e) => e.code);
test('cofre: cria, fecha, abre com a palavra-passe e não a deixa em lado nenhum', async (t) => {
  const { dir, make } = rig(t), a = make(), r = await a.create(WHO, async (d, s) => fs.writeFileSync(path.join(d, 'memory.dat'), s.encryptString('gosto de física')));
  assert.match(r.code, /^([2-9A-HJKMNP-TV-Z]{5}-){4}[2-9A-HJKMNP-TV-Z]{5}$/); const b = make(); assert.deepEqual(b.view().map(({ name, email, auto }) => ({ name, email, auto })), [{ name: 'Conta Teste', email: 'conta.inventada@gmail.com', auto: false }]);
  const { key } = await b.unlock(r.id, WHO.password); assert.equal(vaultSafe(key, r.id).decryptString(fs.readFileSync(path.join(a.dir(r.id), 'memory.dat'))), 'gosto de física');
  const all = fs.readdirSync(dir, { recursive: true }).map((f) => path.join(dir, f)).filter((f) => fs.statSync(f).isFile()).map((f) => fs.readFileSync(f, 'latin1')).join('\n'); for (const s of [WHO.password, r.code, cleanCode(r.code), key.toString('base64'), key.toString('hex'), 'inventada', 'física']) assert.ok(!all.includes(s), s);
  assert.throws(() => vaultSafe(key, 'ffffffffffffffff').decryptString(fs.readFileSync(path.join(a.dir(r.id), 'memory.dat'))), 'os dados de uma conta não passam por os de outra');
});
test('cofre: enganos esperam cada vez mais, também depois de reabrir a app', async (t) => {
  const { make, pass } = rig(t), r = await make().create(WHO); const a = make(); for (let i = 0; i < 3; i++) { assert.equal(await code(a.unlock(r.id, 'errada errada')), 'wrong'); if (i < 2) pass(1); }
  assert.equal(await code(a.unlock(r.id, WHO.password)), 'wait'); assert.equal(await code(make().unlock(r.id, WHO.password)), 'wait'); assert.equal(make().view()[0].wait, 5); assert.equal(await code(a.recover(r.id, r.code, 'outra coisa nova 9')), 'wait');
  pass(6); assert.equal(await code(a.unlock(r.id, 'errada errada')), 'wrong'); assert.equal(make().view()[0].wait, 15); pass(16); assert.ok((await a.unlock(r.id, WHO.password)).key); assert.equal(make().view()[0].wait, 0);
  const many = await Promise.all(Array.from({ length: 6 }, () => code(a.unlock(r.id, 'errada errada')))); assert.equal(many.filter((x) => x === 'wrong').length, 3, 'várias ao mesmo tempo não furam a espera');
});
test('cofre: o código de recuperação dá uma palavra-passe nova e só serve uma vez', async (t) => {
  const { make } = rig(t), a = make(), r = await a.create(WHO); await a.unlock(r.id, WHO.password, true); assert.equal(make().autos().length, 1);
  const n = await a.recover(r.id, r.code.toLowerCase().replaceAll('-', ' '), 'nova palavra comprida 3'); assert.ok(n.key.equals(r.key), 'os dados são os mesmos'); assert.notEqual(n.code, r.code); assert.ok(make().enterAuto(r.id).key.equals(r.key), 'o login automático neste PC continua');
  assert.equal(await code(a.unlock(r.id, WHO.password)), 'wrong'); assert.equal(await code(a.recover(r.id, r.code, 'mais uma palavra 44')), 'wrong'); assert.ok((await make().unlock(r.id, 'nova palavra comprida 3')).key); assert.ok(fs.readFileSync(`${a.file}.bak`).equals(fs.readFileSync(a.file)), 'a cópia que abria com a antiga desaparece');
  const c = await a.change(r.id, 'nova palavra comprida 3', 'terceira palavra 555'); assert.ok(c.key.equals(r.key));
});
test('cofre: login automático em mais de uma conta, a última primeiro, e desligar apaga a chave', async (t) => {
  const { make, pass } = rig(t), a = make(), x = await a.create(WHO), y = await a.create({ ...WHO, name: 'Outra', email: 'outra.inventada@gmail.com' }); await a.unlock(x.id, WHO.password, true); pass(1); await a.unlock(y.id, WHO.password, true);
  assert.deepEqual(make().autos().map((q) => q.id), [y.id, x.id]); a.settle(a.get(y.id), y.key, false); assert.deepEqual(make().autos().map((q) => q.id), [x.id]); a.settle(a.get(x.id), x.key, false); assert.ok(!fs.readFileSync(`${a.file}.bak`, 'utf8').includes('keep'));
});
test('cofre: até cinco contas, sem nomes repetidos nem palavras-passe fracas', async (t) => {
  const { make } = rig(t), a = make(); for (let i = 0; i < 5; i++) await a.create({ ...WHO, name: `Teste ${i}`, email: `teste${i}@gmail.com` }); assert.equal(await code(a.create({ ...WHO, name: 'Sexta' })), 'full'); const id = a.all[0].id, d = a.forget(id); assert.ok(d.endsWith(id)); assert.equal(await code(a.create({ ...WHO, name: 'teste 1' })), 'taken');
  assert.equal(await code(a.create({ ...WHO, name: 'X', email: 'x@outro' })), 'email'); assert.equal(await code(a.create({ ...WHO, name: '../x' })), 'name');
  for (const [p, r] of [['curta', 'short'], ['aaaaaaaaaaaa', 'weak'], ['1234567890', 'weak'], ['palavra-passe', 'weak'], ['conta teste1', 'weak'], ['guarda-chuva azul 7', null]]) assert.equal(badPassword(p, WHO), r, p);
});
test('cofre: se falha a meio de criar, não fica conta nenhuma nem restos', async (t) => {
  const { make, dir } = rig(t), a = make(); assert.equal(await code(a.create(WHO, async (d) => { fs.writeFileSync(path.join(d, 'x'), 'x'); throw Object.assign(new Error('x'), { code: 'ENOSPC' }); })), 'ENOSPC'); assert.deepEqual(make().all, []); assert.deepEqual(fs.readdirSync(path.join(dir, 'accounts')), []);
  const r = await a.create(WHO), save = a.save; a.save = () => { throw Object.assign(new Error('x'), { code: 'ENOSPC' }); }; assert.equal(await code(a.recover(r.id, r.code, 'nova palavra comprida 3')), 'ENOSPC'); a.save = save; assert.ok((await make().unlock(r.id, WHO.password)).key, 'a palavra-passe antiga continua a servir');
});
test('cofre: ficheiro das contas estragado volta ao anterior; mexido não abre', async (t) => {
  const { make } = rig(t), a = make(), r = await a.create(WHO); await a.unlock(r.id, WHO.password); assert.ok(fs.existsSync(`${a.file}.bak`)); fs.writeFileSync(a.file, '{"v":1,"acc'); assert.equal(make().all.length, 1); assert.ok((await make().unlock(r.id, WHO.password)).key);
  const b = make(), j = b.get(r.id), box = Buffer.from(j.pass.box, 'base64'); box[20] ^= 1; j.pass.box = box.toString('base64'); assert.equal(await code(b.unlock(r.id, WHO.password)), 'wrong'); fs.writeFileSync(a.file, '{"v":2,"accounts":[]}'); assert.throws(make, { code: 'newer' });
});
test('gravar: disco cheio ou falha a meio nunca estraga o que lá estava', (t) => {
  const { dir } = rig(t), f = path.join(dir, 'a.json'); writeAtomic(f, 'um', { keep: true }); writeAtomic(f, 'dois', { keep: true }); assert.equal(fs.readFileSync(`${f}.bak`, 'utf8'), 'um');
  const real = fs.writeFileSync; fs.writeFileSync = () => { throw Object.assign(new Error('cheio'), { code: 'ENOSPC' }); }; try { assert.throws(() => writeAtomic(f, 'três', { keep: true }), { code: 'ENOSPC' }); } finally { fs.writeFileSync = real; } assert.equal(fs.readFileSync(f, 'utf8'), 'dois'); assert.deepEqual(fs.readdirSync(dir).sort(), ['a.json', 'a.json.bak']);
  const parse = (b) => { const s = b.toString(); if (s === 'lixo') throw new Error('x'); return s; }; fs.writeFileSync(f, 'lixo'); assert.deepEqual(readSafe(f, parse), { value: 'um', restored: true }); assert.equal(fs.readFileSync(`${f}.broken`, 'utf8'), 'lixo'); fs.rmSync(f); assert.equal(readSafe(f, parse).value, 'um'); assert.equal(readSafe(path.join(dir, 'nada'), parse), null);
});
test('cofre: a derivação verdadeira demora o suficiente para travar quem adivinha', async () => { const t = performance.now(); await derive('x', Buffer.alloc(16), KDF); const ms = performance.now() - t; assert.ok(ms > 100 && ms < 8000, `${ms}`); for (let i = 0; i < 50; i++) assert.equal(cleanCode(newCode()).length, 25); });
