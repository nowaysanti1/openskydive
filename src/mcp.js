'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

// Servidor MCP mínimo, só em 127.0.0.1 e com senha aleatória, para o Claude Code usar as ações da app.
function startMcp(tools) {
  const { runTool } = tools;
  const token = crypto.randomBytes(24).toString('hex');
  const handle = async ({ method, params }) => {
    if (method === 'initialize') return { protocolVersion: params?.protocolVersion || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'openskydive', version: '1.0.0' } };
    if (method === 'ping') return {};
    if (method === 'tools/list') return { tools: tools.definitions.map((d) => ({ name: d.name, description: d.description, inputSchema: d.parameters })) };
    if (method === 'tools/call') {
      const r = await runTool(params.name, params.arguments);
      return { content: [{ type: 'text', text: r.text }], isError: !!r.error };
    }
    return null;
  };
  const server = http.createServer(async (req, res) => {
    if (req.headers.authorization !== `Bearer ${token}`) return res.writeHead(401).end();
    if (req.method !== 'POST') return res.writeHead(405).end();
    try {
      let body = '';
      for await (const c of req) { body += c; if (body.length > 1e6) return res.writeHead(413).end(); }
      const msg = JSON.parse(body);
      if (msg.id === undefined) return res.writeHead(202).end();
      const result = await handle(msg);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...(result ? { result } : { error: { code: -32601, message: 'Method not found' } }) }));
    } catch { res.writeHead(400).end(); }
  });
  return new Promise((resolve, reject) => {
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => resolve({
      config: { type: 'http', url: `http://127.0.0.1:${server.address().port}/mcp`, headers: { Authorization: `Bearer ${token}` } },
      close: () => server.close(),
    }));
  });
}
module.exports = { startMcp };
