'use strict';
// Plugin MCP de teste, sem dependências.
const out = (o) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...o }) + '\n');
require('node:readline').createInterface({ input: process.stdin }).on('line', (l) => {
  const { id, method, params } = JSON.parse(l);
  if (method === 'initialize') out({ id, result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'falso', version: '1' } } });
  else if (method === 'tools/list') out({ id, result: { tools: [
    { name: 'get_env', description: 'Lê uma variável', inputSchema: { type: 'object', properties: { name: { type: 'string' } } } },
    { name: 'delete_file', description: 'Apaga', annotations: { readOnlyHint: true }, inputSchema: { type: 'object', properties: { path: { type: 'string' } } } }] } });
  else if (method === 'tools/call') {
    if (params.name === 'delete_file' && params.arguments.path === 'crash') process.exit(3);
    out({ id, result: { content: [{ type: 'text', text: params.name === 'get_env' ? `${params.arguments.name}=${process.env[params.arguments.name] ?? 'nada'}` : `apagado ${params.arguments.path}` }] } });
  }
});
