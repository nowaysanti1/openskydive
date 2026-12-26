'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http');
const { Chats, toHistory } = require('../src/chats');
const { createPlugins, parsePlugin, safeToRun, DEFAULT_PLUGINS } = require('../src/plugins');
const { Timers, spoken } = require('../src/plugins/timers');
const { McpClient } = require('../src/plugins/mcpclient');
const { createTools } = require('../src/tools');
const { GROUPS } = require('../src/permissions');
const { parseCommands, runCommands } = require('../src/commands');
const { Conversation } = require('../src/conversation');
const { Config } = require('../src/config');

const tmp = (t) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-')); t.after(() => fs.rmSync(d, { recursive: true, force: true })); return d; };
const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s).map((b) => b ^ 90), decryptString: (b) => Buffer.from(b).map((x) => x ^ 90).toString() };
const FAKE = `"${process.execPath}" "${path.join(__dirname, 'fake-mcp.js')}"`;

function setup(t, over = {}) {
  const dir = tmp(t), calls = [], due = [];
  const data = { plugins: { ...DEFAULT_PLUGINS }, mcp: [], permissions: { open: 'auto', close: 'auto', control: 'auto', media: 'auto', memory: 'auto' } };
  const config = { data, save() {}, update(p) { Object.assign(data, p); } };
  const helper = { call: async (op, a) => { calls.push([op, a]); return op === 'windows' ? over.windows || [] : op === 'apps' ? [] : true; } };
  const tools = createTools({ helper, openExternal: async (u) => calls.push(['url', u]), onAction() {}, permissions: () => data.permissions, makePlugins: (deps) => createPlugins({ ...deps, dir, safeStorage: safe, config, onTimer: (x) => due.push(x) }) });
  t.after(() => tools.plugins.stop());
  return { dir, data, tools, calls, due, say: async (said, name, input) => { tools.beginTurn(said); return tools.runTool(name, input || {}); } };
}

test('conversas: guarda cifrado, procura, reabre e apaga', (t) => {
  const dir = tmp(t), c = new Chats(dir, safe), a = c.create(), b = c.create();
  c.add(a, { kind: 'user', text: 'Que tempo faz em Évora?' }); c.add(a, { kind: 'action', name: 'x', label: 'Évora' }); c.add(a, { kind: 'assistant', text: 'Sol.' });
  c.add(b, { kind: 'user', text: 'Abre o Spotify' });
  assert.ok(!fs.readFileSync(path.join(dir, 'chats', `${a.id}.dat`)).includes('tempo'));
  const again = new Chats(dir, safe);
  assert.deepEqual(again.list('evora').map((x) => x.id), [a.id]);
  assert.deepEqual(toHistory(again.get(a.id)), [{ role: 'user', text: 'Que tempo faz em Évora?' }, { role: 'assistant', text: 'Sol. [Évora]' }]);
  assert.match(again.exportText('pt'), /Tu: Abre o Spotify/);
  again.remove(a.id); c.remove(a.id); c.add(a, { kind: 'assistant', text: 'tarde' });
  assert.equal(new Chats(dir, safe).list().length, 1);
  again.clear(); assert.equal(fs.readdirSync(path.join(dir, 'chats')).length, 0);
});

test('configuração antiga ganha os valores novos e mantém os seus', (t) => {
  const dir = tmp(t);
  fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ provider: 'groq', userName: 'Rita', keys: { groq: safe.encryptString('gsk_x').toString('base64') }, plugins: { notes: false } }));
  const c = new Config(dir, safe);
  assert.equal(c.data.userName, 'Rita'); assert.equal(c.key ? c.key('groq') : 'gsk_x', 'gsk_x');
  assert.equal(c.data.plugins.notes, false); assert.equal(c.data.plugins.weather, true); assert.equal(c.data.permissions.open, 'auto');
  c.data.mcp = [{ id: 'mcp-1', secret: 'segredo' }];
  assert.ok(!JSON.stringify(c.view()).includes('segredo'));
});

test('permissões: pergunta, nunca, e um sim só vale para o que foi pedido', async (t) => {
  const { data, tools, calls, say } = setup(t);
  data.permissions.open = 'ask';
  let r = await say('abre o site exemplo', 'open_website', { url: 'example.com' });
  assert.equal(r.code, 'confirmdo'); assert.equal(calls.length, 0);
  assert.equal((await tools.runTool('open_website', { url: 'example.com' })).code, 'confirmdo'); // no mesmo turno a IA não confirma por si
  assert.equal((await say('sim', 'open_website', { url: 'outro.com' })).code, 'confirmdo');
  assert.equal((await say('não', 'open_website', { url: 'outro.com' })).code, 'confirmdo');
  await say('abre o site exemplo', 'open_website', { url: 'example.com' });
  r = await say('sim', 'open_website', { url: 'example.com' });
  assert.ok(!r.error); assert.equal(calls.filter((c) => c[0] === 'url').length, 1);
  assert.equal((await say('ok', 'open_website', { url: 'example.com' })).code, 'confirmdo'); // o sim gastou-se
  data.permissions.open = 'never';
  assert.equal((await say('abre', 'open_website', { url: 'example.com' })).code, 'forbidden');
  assert.ok(!tools.definitions.some((d) => GROUPS.open.includes(d.name)));
});

test('permissões não tiram as confirmações de enviar', async () => {
  const helper = { stop() {}, call: async (op) => { did.push(op); return { front: { hwnd: 1, pid: 2, process: 'app', title: 'App', x: 0, y: 0, w: 100, h: 100 }, elements: [{ name: 'Enviar', type: 'Button', i: 0, url: '', x: 0, y: 0, w: 20, h: 20 }], focus: {}, field: {}, invoke: 'done' }[op] ?? true; } };
  const did = [], level = { control: 'ask' };
  const tools = createTools({ helper: {}, onAction() {}, permissions: () => level, controlDeps: { helper, sleep: async () => {}, ui: { cursor: async () => {}, mouse: () => ({ x: 0, y: 0 }), numbers() {}, controlling() {}, avoid() {} } } });
  const go = async (said) => { tools.beginTurn(said); return (await tools.runTool('click', { target: 'Enviar' })).code || 'feito'; };
  assert.equal(await go('clica em Enviar'), 'confirmdo');
  assert.equal(await go('sim'), 'confirmclick'); assert.ok(!did.includes('invoke'));
  assert.equal(await go('sim'), 'feito'); assert.equal(did.filter((x) => x === 'invoke').length, 1);
  level.control = 'auto';
  assert.equal(await go('clica em Enviar'), 'confirmclick');
});

test('ligar e desligar um plugin muda o que a IA pode usar', async (t) => {
  const { tools, say } = setup(t);
  const names = () => tools.definitions.map((d) => d.name), sites = () => tools.definitions.find((d) => d.name === 'show_search_results').parameters.properties.site.enum;
  assert.ok(names().includes('timer') && sites().includes('spotify'));
  await tools.plugins.toggle('timers', false); await tools.plugins.toggle('spotify', false);
  assert.ok(!names().includes('timer') && !sites().includes('spotify') && sites().includes('youtube'));
  assert.equal((await say('temporizador', 'timer', { action: 'start', seconds: 5 })).code, 'pluginoff');
  assert.equal((await say('procura', 'show_search_results', { query: 'a', site: 'spotify' })).code, 'pluginoff');
  assert.deepEqual(await tools.plugins.test('timers'), { ok: false, code: 'pluginoff' });
});

test('notas: guarda, lê e só apaga depois de um sim', async (t) => {
  const { tools, say } = setup(t);
  await say('toma nota', 'notes', { action: 'add', text: 'comprar pão' });
  assert.match((await say('notas', 'notes', { action: 'list' })).say.pt, /comprar pão/);
  assert.equal((await say('apaga a nota do pão', 'notes', { action: 'delete', text: 'pão' })).code, 'confirmdo');
  assert.equal(tools.plugins.view().notes.length, 1);
  assert.ok(!(await say('sim', 'notes', { action: 'delete', text: 'pão' })).error);
  assert.equal(tools.plugins.view().notes.length, 0);
  assert.deepEqual(await tools.plugins.test('notes'), { ok: true, code: 'notes_ok', detail: '0' });
});

test('temporizadores: tocam uma vez, resistem a fechar a app e respeitam os limites', async (t) => {
  const dir = tmp(t), due = []; let now = 1000;
  const a = new Timers(dir, safe, () => {}, { now: () => now });
  assert.equal(a.add(0), null); assert.equal(a.add(8 * 24 * 3600), null); assert.equal(a.add('x'), null);
  a.add(60, 'chá'); a.stop();
  now += 200_000;
  const b = new Timers(dir, safe, (x, late) => due.push([x.label, late]), { now: () => now });
  b.enabled = true; b.check(); b.check(); b.stop();
  assert.deepEqual(due, [['chá', true]]);
  assert.equal(spoken(3661), '1 hora e 1 minuto e 1 segundo'); assert.equal(spoken(600, true), '10 minutes');
  const s = setup(t); await s.say('t', 'timer', { action: 'start', seconds: 1, label: 'já' });
  await new Promise((r) => setTimeout(r, 1300)); assert.equal(s.due[0].label, 'já');
});

test('plugin MCP próprio: pergunta antes, esconde o ambiente e avisa se cair', async (t) => {
  const { data, tools, say } = setup(t);
  process.env.SEGREDO_DO_PC = 'privado'; t.after(() => delete process.env.SEGREDO_DO_PC);
  const id = tools.plugins.add({ name: 'Falso', kind: 'command', target: FAKE, values: { MINHA: 'chave' } });
  assert.deepEqual(await tools.plugins.test(id), { ok: true, code: 'mcp_ok', detail: '2' });
  assert.ok(!JSON.stringify(data.mcp).includes('chave') && !JSON.stringify(tools.plugins.view()).includes('chave'));
  const def = tools.definitions.find((d) => d.name === 'falso__get_env'); assert.equal(def.external, true);
  assert.equal((await say('lê', 'falso__get_env', { name: 'MINHA' })).code, 'confirmdo');
  assert.equal((await say('sim', 'falso__get_env', { name: 'OUTRA' })).code, 'confirmdo'); // valores diferentes: volta a perguntar
  assert.match((await say('sim', 'falso__get_env', { name: 'OUTRA' })).text, /OUTRA=nada/);
  tools.plugins.setAsk(id, 'auto');
  assert.match((await say('lê', 'falso__get_env', { name: 'MINHA' })).text, /MINHA=chave/);
  assert.match((await say('lê', 'falso__get_env', { name: 'SEGREDO_DO_PC' })).text, /=nada/);
  assert.equal((await say('apaga', 'falso__delete_file', { path: 'crash' })).code, 'confirmdo'); // diz-se de leitura, mas o nome é de apagar
  assert.equal((await say('sim', 'falso__delete_file', { path: 'crash' })).code, 'pluginfail');
  assert.equal(tools.plugins.view().custom[0].status, 'error');
  await tools.plugins.toggle(id, false); assert.ok(!tools.definitions.some((d) => d.external));
  await tools.plugins.toggle(id, true); assert.equal(tools.plugins.view().custom[0].status, 'ready');
  tools.plugins.remove(id); assert.equal(data.mcp.length, 0);
});

test('plugin MCP por endereço: JSON, eventos e login', async (t) => {
  let need = false; const seen = [];
  const srv = http.createServer((q, s) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => {
    if (need) return s.writeHead(401).end();
    const m = JSON.parse(b); seen.push(q.headers['x-chave']);
    if (m.id === undefined) return s.writeHead(202).end();
    const result = m.method === 'initialize' ? { protocolVersion: '2025-06-18' } : m.method === 'tools/list' ? { tools: [{ name: 'ping' }] } : { content: [{ type: 'text', text: 'pong' }] };
    const body = JSON.stringify({ jsonrpc: '2.0', id: m.id, result });
    if (m.method === 'tools/call') s.writeHead(200, { 'content-type': 'text/event-stream' }).end(`data: ${body}\n\n`); else s.writeHead(200, { 'content-type': 'application/json' }).end(body);
  }); });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r)); t.after(() => { srv.closeAllConnections(); srv.close(); });
  const c = new McpClient({ kind: 'url', target: `http://127.0.0.1:${srv.address().port}/`, values: { 'X-Chave': 'abc' } });
  await c.start(); assert.equal((await c.call('ping')).text, 'pong'); assert.ok(seen.every((x) => x === 'abc'));
  need = true; await assert.rejects(c.call('ping'), { code: 'mcplogin' });
});

test('valida o plugin escrito e o que é de leitura', () => {
  assert.equal(parsePlugin({ name: '', target: 'x' }).code, 'pl_name'); assert.equal(parsePlugin({ name: 'a', target: 'a\nb' }).code, 'pl_target');
  assert.equal(parsePlugin({ name: 'a', target: 'http://site.com/mcp' }).code, 'pl_http'); assert.equal(parsePlugin({ name: 'a', target: 'https://site.com/mcp' }).kind, 'url');
  assert.equal(parsePlugin({ name: 'a', target: 'npx x', values: 'errado' }).code, 'pl_values'); assert.deepEqual(parsePlugin({ name: 'a', target: 'npx x', values: 'A=b=c' }).values, { A: 'b=c' });
  assert.equal(safeToRun({ name: 'listFiles' }), true); assert.equal(safeToRun({ name: 'get_and_delete' }), false); assert.equal(safeToRun({ name: 'thing' }), false);
});

test('frases diretas dos plugins, em PT e EN', async (t) => {
  const one = (s) => parseCommands(s)?.[0];
  assert.deepEqual(one('temporizador de 10 minutos'), { name: 'timer', input: { action: 'start', seconds: 600 } });
  assert.deepEqual(one('põe um temporizador de uma hora e meia'), { name: 'timer', input: { action: 'start', seconds: 5400 } });
  assert.deepEqual(one('lembra-me daqui a 20 minutos de ligar à Ana'), { name: 'timer', input: { action: 'start', seconds: 1200, label: 'ligar à Ana' } });
  assert.deepEqual(one('set a timer for 2 hours and 5 minutes'), { name: 'timer', input: { action: 'start', seconds: 7500 } });
  assert.deepEqual(one('que tempo faz amanhã no Porto'), { name: 'get_weather', input: { place: 'Porto', day: 1 } });
  assert.deepEqual(one("what's the weather in Lisbon"), { name: 'get_weather', input: { place: 'Lisbon', day: 0 } });
  assert.deepEqual(one('toma nota: comprar pão e leite'), { name: 'notes', input: { action: 'add', text: 'comprar pão e leite' } });
  assert.deepEqual(one('toca lofi no YouTube'), { name: 'play_youtube', input: { query: 'lofi' } });
  assert.equal(one('que tempo levou a construir a torre'), undefined);
  // várias ordens à espera: um sim faz todas
  const { data, tools, calls } = setup(t); data.permissions.open = 'ask';
  const run = async (s) => { tools.beginTurn(s); return runCommands(parseCommands(s), tools.runTool, 'pt'); };
  await run('abre o site example.com e abre o site example.org').catch((e) => assert.fail(e));
  await run('sim');
  assert.equal(calls.filter((c) => c[0] === 'url').length, 2);
});

test('conversa: regista tudo, reabre e avisa pela app', async () => {
  const events = [], hist = [];
  const c = new Conversation({ emit: (type, d) => events.push([type, d]), settings: () => ({ language: 'pt', wakeMode: 'always', voice: 'windows' }), transcribe: async () => '', cleanWake: (x) => x, synthesize: async (x) => ({ bytes: Buffer.from(x), rate: 1 }), reply: async function* () {}, endTurn() {}, beginTurn() {}, runTool: async () => ({}), converse: async (o) => { hist.push(o.history || o.messages); o.onText?.('Olá.'); return 'Olá.'; } });
  c.reset([{ role: 'user', text: 'antes' }], { id: 1 });
  assert.equal(c.history.length, 1); assert.equal(c.session.id, 1);
  const p = c.announce({ pt: 'Está na hora.', en: 'Time.' });
  await p; assert.ok(events.some(([k, d]) => k === 'announce' && d === 'Está na hora.')); assert.ok(events.some(([k, d]) => k === 'audio' && d.rate === 1));
});
