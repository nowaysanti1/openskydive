'use strict';
const Anthropic = require('@anthropic-ai/sdk').default;
const { ApiError, classify } = require('./http');

const PREFERRED = 'claude-opus-5-6';

// Só a chave que o utilizador deu, sem herdar nada das variáveis de ambiente.
const connect = (apiKey, options) => new Anthropic({ apiKey, authToken: null, baseURL: 'https://api.anthropic.com', ...options });

function translate(e) {
  if (e instanceof Anthropic.APIUserAbortError) { const a = new Error('abort'); a.name = 'AbortError'; return a; }
  if (e instanceof Anthropic.APIConnectionError) return new ApiError('network', e.message);
  if (e instanceof Anthropic.AuthenticationError) return new ApiError('invalid', e.message, 401);
  if (e instanceof Anthropic.RateLimitError) return new ApiError('ratelimit', e.message, 429);
  if (e instanceof Anthropic.APIError) {
    const detail = e.error?.error?.message || e.message;
    return new ApiError(classify(e.status, detail), detail, e.status);
  }
  return e;
}

const params = (model, system, messages, tools) => ({
  model,
  max_tokens: 16000,
  output_config: { effort: 'low' }, // conversa falada: responder depressa
  system,
  messages,
  tools,
  // Se um pedido for recusado pelo filtro, o servidor tenta outro modelo.
  betas: ['server-side-fallback-2026-07-01'],
  fallbacks: 'default',
});

module.exports = {
  async test(key) {
    const client = connect(key, { maxRetries: 1, timeout: 30_000 });
    try {
      const models = [];
      for await (const m of client.models.list()) models.push(m.id);
      const model = models.includes(PREFERRED) ? PREFERRED : models[0];
      await client.messages.create({ model, max_tokens: 1000, messages: [{ role: 'user', content: 'Reply with: ok' }] });
      return { models, model };
    } catch (e) { throw translate(e); }
  },

  // Uma imagem, uma resposta curta em texto.
  async see({ key, model, jpeg, text, signal }) {
    const client = connect(key);
    try {
      const msg = await client.beta.messages.create({ ...params(model, 'You locate things in screenshots.', [{ role: 'user', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } }, { type: 'text', text }] }], undefined), max_tokens: 4000 }, { signal });
      return msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    } catch (e) { throw translate(e); }
  },

  async *chat({ key, model, system, history, tools, runTool, signal, plain }) {
    const client = connect(key);
    const messages = history.map((m) => ({ role: m.role, content: m.text }));
    const toolDefs = [
      { type: 'web_search_20260318', name: 'web_search', max_uses: 4 },
      ...tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.parameters })),
    ];
    let container;
    try {
      for (let round = 0; round < 10; round++) {
        const body = params(model, system, messages, plain ? undefined : toolDefs);
        if (container) body.container = container;
        const stream = client.beta.messages.stream(body, { signal });
        for await (const ev of stream) {
          if (ev.type === 'content_block_delta' && ev.delta.type === 'text_delta') yield { text: ev.delta.text };
          else if (ev.type === 'content_block_start' && ev.content_block.type === 'server_tool_use') yield { searching: true };
        }
        const msg = await stream.finalMessage();
        container = msg.container?.id || container;
        if (msg.stop_reason === 'refusal') throw new ApiError('refusal', msg.stop_details?.explanation || '');
        messages.push({ role: 'assistant', content: msg.content });
        if (msg.stop_reason === 'pause_turn') continue;
        if (msg.stop_reason !== 'tool_use') return;
        const calls = msg.content.filter((b) => b.type === 'tool_use');
        const results = await Promise.all(calls.map(async (c) => {
          const r = await runTool(c.name, c.input);
          return { type: 'tool_result', tool_use_id: c.id, content: r.text, is_error: r.error };
        }));
        messages.push({ role: 'user', content: results });
        yield { break: true };
      }
    } catch (e) { throw translate(e); }
  },
};
