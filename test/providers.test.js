'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { providers } = require('../src/providers');
const { startMcp } = require('../src/mcp');
const { definitions } = require('../src/tools');

const sse = (events) => new Response(events.map((e) => `event: ${e.type || 'x'}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
const claudeMessage = (blocks, stop) => [
  { type: 'message_start', message: { id: 'm', type: 'message', role: 'assistant', model: 'x', content: [], stop_reason: null, usage: { input_tokens: 1, output_tokens: 1 } } },
  ...blocks.flatMap((b, index) => b.type === 'text'
    ? [{ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } }, { type: 'content_block_stop', index }]
    : [{ type: 'content_block_start', index, content_block: { ...b, input: {} } }, { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }, { type: 'content_block_stop', index }]),
  { type: 'message_delta', delta: { stop_reason: stop }, usage: { output_tokens: 5 } }, { type: 'message_stop' },
];
async function collect(provider, extra) {
  const calls = []; let text = '';
  for await (const ev of providers[provider].chat({ key: 'k', model: 'm', system: 's', history: [{ role: 'user', text: 'abre' }], tools: definitions,
    runTool: async (n, i) => { calls.push([n, i]); return { text: 'Opened' }; }, signal: new AbortController().signal, ...extra })) text += ev.text || '';
  return { calls, text };
}
async function withFetch(replies, fn) {
  const real = globalThis.fetch; const bodies = [];
  globalThis.fetch = async (u, o) => { bodies.push(JSON.parse(o.body)); return replies.shift(); };
  try { return { ...(await fn()), bodies }; } finally { globalThis.fetch = real; }
}

test('Claude: pede ferramenta, recebe resultado e responde', async () => {
  const r = await withFetch([
    sse(claudeMessage([{ type: 'tool_use', id: 't1', name: 'open_app', input: { name: 'Calculadora' } }], 'tool_use')),
    sse(claudeMessage([{ type: 'text', text: 'Já abri.' }], 'end_turn')),
  ], () => collect('claude'));
  assert.deepEqual(r.calls, [['open_app', { name: 'Calculadora' }]]);
  assert.equal(r.text, 'Já abri.');
  assert.equal(r.bodies[1].messages[2].content[0].tool_use_id, 't1');
});
test('Gemini: devolve as partes intactas e o id da função', async () => {
  const part = { functionCall: { name: 'open_app', id: 'f1', args: { name: 'X' } }, thoughtSignature: 'abc' };
  const r = await withFetch([
    sse([{ candidates: [{ content: { parts: [{ text: 'a pensar', thought: true }, part] } }] }]),
    sse([{ candidates: [{ content: { parts: [{ text: 'Feito.' }] } }] }]),
  ], () => collect('gemini'));
  assert.equal(r.text, 'Feito.');
  assert.deepEqual(r.bodies[1].contents[1].parts[1], part);
  assert.equal(r.bodies[1].contents[2].parts[0].functionResponse.id, 'f1');
});
test('Grok e ChatGPT: ciclo da Responses API', async () => {
  for (const p of ['grok', 'openai']) {
    const call = { type: 'function_call', call_id: 'c', name: 'open_app', arguments: '{"name":"X"}', status: 'completed' };
    const r = await withFetch([
      sse([{ type: 'response.completed', response: { output: [call] } }]),
      sse([{ type: 'response.output_text.delta', delta: 'Feito.' }, { type: 'response.completed', response: { output: [] } }]),
    ], () => collect(p));
    assert.equal(r.text, 'Feito.'); assert.equal(r.calls.length, 1);
    assert.deepEqual(r.bodies[1].input.slice(1), [call, { type: 'function_call_output', call_id: 'c', output: 'Opened' }]);
  }
});

const groq = (deltas) => sse(deltas.map((delta) => ({ choices: [{ delta }] })));
test('Groq: pesquisa num modelo à parte e faz várias ações num pedido', async () => {
  const r = await withFetch([
    groq([{ tool_calls: [{ index: 0, id: 'a', function: { name: 'open_app', arguments: '{"na' } }] }, { tool_calls: [{ index: 0, function: { arguments: 'me":"X"}' } }, { index: 1, id: 'b', function: { name: 'web_search', arguments: '{"query":"tempo"}' } }] }]),
    new Response(JSON.stringify({ choices: [{ message: { content: 'Sol【1†L1】.' } }] })),
    groq([{ content: 'Feito.' }]),
  ], () => collect('groq'));
  assert.equal(r.text, 'Feito.'); assert.deepEqual(r.calls, [['open_app', { name: 'X' }]]);
  assert.equal(r.bodies[1].model, 'openai/gpt-oss-20b'); assert.equal(r.bodies[1].tools[0].type, 'browser_search');
  assert.deepEqual(r.bodies[2].messages.slice(-2).map((m) => [m.tool_call_id, m.content]), [['a', 'Opened'], ['b', 'Sol.']]);
});
test('Groq: no limite troca de modelo; se ambos estiverem no limite diz quanto esperar', async () => {
  const full = (s) => new Response('{"error":{"message":"Rate limit reached"}}', { status: 429, headers: { 'retry-after': s } });
  const ok = await withFetch([full('9'), groq([{ content: 'Olá.' }])], () => collect('groq', { model: 'openai/gpt-oss-120b' }));
  assert.equal(ok.text, 'Olá.'); assert.equal(ok.bodies[1].model, 'openai/gpt-oss-20b');
  await assert.rejects(withFetch([full('45'), full('9')], () => collect('groq')), (e) => e.code === 'ratelimit' && e.wait === 45);
});

test('Claude Code real contra API simulada: usa a ação via MCP', { skip: !providers.claudecode.findClaude(), timeout: 60_000 }, async () => {
  const seen = [];
  const server = http.createServer(async (req, res) => {
    let b = ''; for await (const c of req) b += c;
    if (!req.url.startsWith('/v1/messages') || req.url.includes('count_tokens')) return res.writeHead(404).end('{}');
    const body = JSON.parse(b); seen.push(body);
    const done = JSON.stringify(body.messages).includes('tool_result');
    const tool = (body.tools || []).find((t) => t.name.endsWith('open_app'));
    const msg = done || !tool ? claudeMessage([{ type: 'text', text: 'Já abri.' }], 'end_turn')
      : claudeMessage([{ type: 'tool_use', id: 'toolu_1', name: tool.name, input: { name: 'Calculadora' } }], 'tool_use');
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    res.end(msg.map((e) => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const old = process.env.ANTHROPIC_BASE_URL;
  process.env.ANTHROPIC_BASE_URL = `http://127.0.0.1:${server.address().port}`;
  const calls = [];
  const mcp = await startMcp({ definitions, runTool: async (n, i) => { calls.push([n, i]); return { text: 'Opened Calculadora' }; } });
  try {
    const r = await collect('claudecode', { key: 'sk-ant-teste', model: 'default', mcp: mcp.config });
    assert.deepEqual(calls, [['open_app', { name: 'Calculadora' }]]);
    assert.equal(r.text, 'Já abri.');
    const names = seen.find((s) => s.tools?.length).tools.map((t) => t.name);
    assert.ok(!names.some((n) => /Bash|Edit|Write|PowerShell|^Read$/.test(n)), names.join());
    assert.ok(!JSON.stringify(seen[0].system).includes('RTK'));
  } finally {
    if (old === undefined) delete process.env.ANTHROPIC_BASE_URL; else process.env.ANTHROPIC_BASE_URL = old;
    mcp.close(); server.closeAllConnections(); server.close();
  }
});
