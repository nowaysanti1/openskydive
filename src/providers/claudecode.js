'use strict';
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');
const { ApiError, classify } = require('./http');

function findClaude() {
  const dirs = [path.join(os.homedir(), '.local', 'bin'), ...(process.env.PATH || '').split(';'), path.join(process.env.APPDATA || '', 'npm')];
  for (const name of ['claude.exe', 'claude.cmd']) {
    for (const d of dirs) {
      const p = path.join(d.replace(/"/g, ''), name);
      if (d && fs.existsSync(p)) return p;
    }
  }
  return null;
}

function childEnv(key) {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDECODE|CLAUDE_CODE_|CLAUDE_AGENT|ELECTRON_)/.test(k)) delete env[k];
  env.CLAUDE_CODE_MAX_RETRIES = '2'; // numa conversa falada não se espera minutos: explica-se o que falhou
  if (key) { env.ANTHROPIC_API_KEY = key; delete env.ANTHROPIC_AUTH_TOKEN; }
  return env;
}

// O que falhou, a partir da mensagem e do último erro que o serviço devolveu.
function failure(detail, status) {
  if (/log ?in|authenticat|oauth/i.test(detail)) return 'notloggedin';
  if (status === 429 || /\b429\b|(?:hit|reached) (?:your|the) .{0,30}limit|usage limit|rate.?limit/i.test(detail)) return 'ratelimit';
  if (status === null || /connection error|unable to connect|econnrefused|enotfound|network|fetch failed/i.test(detail)) return 'network';
  return classify(status || 0, detail);
}

// Usa só pesquisa na web e as ações do OpenSkydive: sem ficheiros nem terminal.
async function* run({ key, model, system, prompt, mcp, web = true, signal }) {
  const exe = findClaude();
  if (!exe) throw new ApiError('notinstalled');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openskydive-'));
  fs.writeFileSync(path.join(dir, 'system.txt'), system);
  fs.writeFileSync(path.join(dir, 'mcp.json'), JSON.stringify({ mcpServers: mcp ? { sky: mcp } : {} }));
  const builtin = web ? 'WebSearch,WebFetch' : '';
  const args = ['-p', '--output-format', 'stream-json', '--verbose', '--include-partial-messages', '--no-session-persistence',
    '--setting-sources=', '--settings', 'settings.json', '--strict-mcp-config', '--mcp-config', 'mcp.json',
    '--system-prompt-file', 'system.txt', '--effort', 'low', '--permission-prompts', 'none',
    `--tools=${builtin}`, `--allowedTools=${builtin}${mcp ? ',mcp__sky' : ''}`];
  fs.writeFileSync(path.join(dir, 'settings.json'), JSON.stringify({ disableAllHooks: true }));
  if (model && model !== 'default') args.push('--model', model);
  const child = spawn(/\.cmd$/i.test(exe) ? `"${exe}"` : exe, args,
    { cwd: dir, env: childEnv(key), windowsHide: true, shell: /\.cmd$/i.test(exe) });
  const kill = () => child.kill();
  signal?.addEventListener('abort', kill, { once: true });
  let stderr = '';
  child.stderr.on('data', (d) => { stderr = (stderr + d).slice(-400); });
  child.stdin.on('error', () => {});
  const closed = new Promise((r) => { child.on('close', r); child.on('error', (e) => { stderr += e.message; r(-1); }); });
  child.stdin.end(prompt);
  try {
    let result = null, status;
    for await (const line of readline.createInterface({ input: child.stdout })) {
      let ev;
      try { ev = JSON.parse(line); } catch { continue; }
      const inner = ev.type === 'stream_event' ? ev.event : null;
      if (inner?.type === 'content_block_delta' && inner.delta.type === 'text_delta') yield { text: inner.delta.text };
      else if (inner?.type === 'content_block_start' && inner.content_block.type === 'tool_use') {
        yield { break: true, searching: /^Web/.test(inner.content_block.name) };
      } else if (ev.type === 'system' && ev.subtype === 'api_retry') status = ev.error_status ?? null;
      else if (ev.type === 'result') result = ev;
    }
    await closed;
    if (signal?.aborted) { const e = new Error('abort'); e.name = 'AbortError'; throw e; }
    if (!result || result.is_error) {
      const detail = String(result?.result || stderr || 'claude parou').slice(0, 300);
      throw new ApiError(failure(detail, status), detail);
    }
  } finally {
    signal?.removeEventListener('abort', kill);
    if (child.exitCode === null) child.kill();
    await closed;
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

module.exports = {
  findClaude, failure,
  async test(key) {
    const signal = AbortSignal.timeout(60_000);
    try {
      for await (const _ of run({ key, model: 'haiku', system: 'Reply with: ok', prompt: 'ok?', web: false, signal }));
    } catch (e) { throw e.name === 'AbortError' ? new ApiError('timeout') : e; }
    return { models: ['default', 'haiku', 'sonnet', 'opus'], model: 'default' };
  },
  async *chat({ key, model, system, history, mcp, signal, plain }) {
    const past = history.slice(0, -1).map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.text}`).join('\n');
    const prompt = (past ? `<conversation_so_far>\n${past}\n</conversation_so_far>\n\n` : '') + history.at(-1).text;
    yield* run({ key, model, system, prompt, mcp: plain ? null : mcp, web: !plain, signal });
  },
};
