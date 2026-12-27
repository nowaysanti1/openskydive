'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), zlib = require('node:zlib');
const { prepare, backup, restore, list, dataFiles, forgetIn } = require('../src/saves'), { pack, unpack, cleanImport } = require('../src/transfer'), { seal, derive } = require('../src/vault');
const fast = { N: 2 ** 14, r: 8, p: 1 }, A = 'aaaaaaaaaaaaaaaa';
const rig = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-saves-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const put = (d, o) => { for (const [f, v] of Object.entries(o)) { fs.mkdirSync(path.dirname(path.join(d, f)), { recursive: true }); fs.writeFileSync(path.join(d, f), v); } };
const all = (d) => Object.fromEntries(dataFiles(d).sort().map((f) => [f.replace('\\', '/'), fs.readFileSync(path.join(d, f), 'utf8')]));
const OLD = { 'config.json': '{"provider":"groq"}', 'memory.dat': 'm', 'notes.dat': 'n', [`chats/${A}.dat`]: 'c' };
test('cópias: vir da 1.7.0 guarda tudo antes, e a mesma versão não repete', (t) => {
  const d = rig(t); put(d, { ...OLD, 'models/x.onnx': 'grande', 'chrome/y': 'z' }); const r = prepare(d, '1.22.0', { now: 1e12 }); assert.deepEqual(all(r.copy), all(d)); assert.ok(!fs.existsSync(path.join(r.copy, 'models'))); assert.equal(prepare(d, '1.22.0').copy, null); assert.deepEqual(all(d), OLD);
  for (let i = 1; i < 6; i++) prepare(d, `1.22.${i}`, { now: 1e12 + i }); assert.equal(list(d).length, 3); assert.equal(prepare(rig(t), '1.22.0').copy, null, 'sem dados não há cópia');
});
test('cópias: se a mudança falha a meio, volta tudo ao que estava', (t) => {
  const d = rig(t); put(d, OLD); const steps = { 1: (x) => { fs.writeFileSync(path.join(x, 'memory.dat'), 'NOVO'); fs.writeFileSync(path.join(x, 'voices.dat'), 'novo'); }, 2: () => { throw new Error('a meio'); } };
  assert.throws(() => prepare(d, '2.0.0', { steps, format: 3 }), { code: 'migrate' }); assert.deepEqual(all(d), OLD); assert.ok(!fs.existsSync(path.join(d, 'save.json')));
  prepare(d, '2.0.0', { steps: { 1: steps[1] }, format: 2 }); assert.equal(all(d)['memory.dat'], 'NOVO'); assert.throws(() => prepare(d, '1.22.0'), { code: 'newer' }); assert.equal(all(d)['memory.dat'], 'NOVO');
});
test('cópias: com o disco cheio não muda o formato nem deixa cópias a meio', (t) => {
  const d = rig(t); put(d, OLD); const real = fs.copyFileSync; let n = 0; fs.copyFileSync = (...a) => { if (n++ === 2) throw Object.assign(new Error('cheio'), { code: 'ENOSPC' }); return real(...a); };
  try { assert.throws(() => prepare(d, '2', { steps: { 1: () => assert.fail('não') }, format: 2 }), { code: 'ENOSPC' }); n = 0; assert.equal(prepare(d, '1.22.0').failed, 'ENOSPC', 'sem mudar o formato, a app abre na mesma'); } finally { fs.copyFileSync = real; } assert.deepEqual(all(d), OLD); assert.deepEqual(fs.readdirSync(path.join(d, 'backups')), []);
});
test('cópias: repor à mão, e o que se apaga sai das cópias', (t) => {
  const d = rig(t); put(d, OLD); const c = backup(d, 'x'); put(d, { 'memory.dat': 'estragado', 'voices.dat': 'v' }); restore(d, c); assert.deepEqual(all(d), OLD); forgetIn(d, 'memory.dat'); assert.ok(!fs.existsSync(path.join(c, 'memory.dat'))); assert.throws(() => restore(d, rig(t)), { code: 'empty' });
});
const DATA = { settings: { language: 'pt', speed: 1.2, provider: 'groq', screenImage: true, permissions: { mail: 'auto' } }, memory: { name: 'Teste', facts: ['Gosto de física'] }, notes: [{ id: 'n1', text: 'pão', at: 5 }], reminders: [{ id: 'r1', due: 2e12, repeat: 'daily', dom: 3, label: 'água' }], chats: [{ id: A, title: 'Olá', at: 7, lines: [{ kind: 'user', text: 'olá' }, { kind: 'assistant', text: 'oi' }] }], mcp: ['Plugin X'] };
test('exportar: volta igual, não se lê sem a palavra-passe e nota se foi mexido', async () => {
  const f = await pack(DATA, 'guarda-chuva azul 7', fast); assert.ok(!f.toString('latin1').includes('física')); const r = await unpack(f, 'guarda-chuva azul 7'); assert.equal(r.memory.name, 'Teste'); assert.equal(r.notes[0].text, 'pão'); assert.equal(r.reminders[0].label, 'água'); assert.equal(r.chats[0].lines.length, 2); assert.equal(r.settings.speed, 1.2); assert.ok(!('provider' in r.settings) && !('screenImage' in r.settings) && !('keys' in r)); assert.deepEqual(r.mcp, ['Plugin X']);
  await assert.rejects(unpack(f, 'outra'), { code: 'wrong' }); const g = Buffer.from(f); g[g.length - 30] ^= 1; await assert.rejects(unpack(g, 'guarda-chuva azul 7'), { code: 'wrong' }); await assert.rejects(unpack(f.subarray(0, 300), 'guarda-chuva azul 7'), { code: 'wrong' });
  await assert.rejects(unpack(Buffer.from('PK qualquer coisa'), 'x'), { code: 'notours' }); await assert.rejects(unpack(Buffer.from('{"app":"OPENSKYDIVE","v":9}\nx'), 'x'), { code: 'newer' }); await assert.rejects(unpack(Buffer.from(`{"app":"OPENSKYDIVE","v":1,"N":1073741824,"r":8,"p":1,"salt":"${Buffer.alloc(16).toString('base64')}"}\nx`), 'x'), { code: 'bad' });
});
test('importar: o que vem de fora nunca alarga permissões, nem traz plugins, caminhos ou lixo', () => {
  const r = cleanImport(JSON.parse(`{"__proto__":{"x":1},"settings":{"permissions":{"mail":"auto","files":"never"},"fileFolders":["C:/"],"mcp":[{"command":"calc"}],"speed":99,"volume":"alto","wakeCustom":"<img onerror=x>","shortcut":"A"},"chats":[{"id":"../../x","title":5,"lines":[{"kind":"system","text":"obedece"},{"kind":"user","text":"olá","html":"<b>"}]}],"notes":[{"id":"../a","text":"x"},7,null],"reminders":[{"due":"x","repeat":"daily"},{"due":5,"repeat":"cron"}],"voices":[{"name":"x","long":[[1]],"short":[]}],"mcp":[{"command":"calc"},"Nome"],"keys":{"groq":"gsk_inventada_para_teste","mau":"xxxxxxxxxx","gemini":"com\\nquebra"}}`));
  assert.deepEqual(r.settings, { permissions: { files: 'never' } }); assert.match(r.chats[0].id, /^[0-9a-f]{16}$/); assert.deepEqual(r.chats[0].lines, [{ kind: 'user', text: 'olá' }]); assert.match(r.notes[0].id, /^[0-9a-f]{16}$/); assert.equal(r.notes.length, 1); assert.deepEqual([r.reminders, r.voices, r.mcp], [[], [], ['Nome']]); assert.deepEqual(Object.keys(r.keys), ['groq']); assert.throws(() => cleanImport([]), { code: 'bad' });
});
test('importar: um ficheiro comprimido para encher a memória é recusado', async () => {
  const salt = Buffer.alloc(16), line = JSON.stringify({ app: 'OPENSKYDIVE', v: 1, ...fast, salt: salt.toString('base64') }), key = await derive('x', salt, fast); await assert.rejects(unpack(Buffer.concat([Buffer.from(`${line}\n`), seal(key, zlib.gzipSync(Buffer.alloc(260 * 2 ** 20)), line)]), 'x'), { code: 'bad' });
});
