'use strict';
// Groq (com q): grátis, com limites por minuto e por dia em cada modelo.
const { ApiError, request, sse } = require('./http');
const BASE = 'https://api.groq.com/openai/v1';
const MAIN = 'openai/gpt-oss-120b';
const SMALL = 'openai/gpt-oss-20b';
const headers = (key) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });
const reasoning = (model) => (model.includes('gpt-oss') ? { reasoning_effort: 'low' } : {});

const post = (key, body, signal) => request(`${BASE}/chat/completions`, { method: 'POST', headers: headers(key), body: JSON.stringify(body), signal });

// Se um modelo chegou ao limite, usa o outro: cada um tem o seu.
async function postWithSpare(key, model, body, signal) {
  try { return await post(key, { model, ...reasoning(model), ...body }, signal); }
  catch (e) {
    if (e.code !== 'ratelimit') throw e;
    const spare = model === MAIN ? SMALL : MAIN;
    try { return await post(key, { model: spare, ...reasoning(spare), ...body }, signal); }
    catch (e2) { throw e2.code === 'ratelimit' ? e : e2; }
  }
}

const SEARCH_TOOL = {
  name: 'web_search',
  description: 'Search the web and get a short written answer. Use for news, weather, prices, or anything recent or uncertain.',
  parameters: { type: 'object', properties: { query: { type: 'string', description: 'A complete question, with place and date when they matter' } }, required: ['query'], additionalProperties: false },
};

async function search(key, query, signal) {
  const res = await postWithSpare(key, SMALL, {
    messages: [{ role: 'user', content: `Today is ${new Date().toDateString()}. Search the web and answer in at most 120 words of plain text, with the key facts and figures: ${query}` }],
    tools: [{ type: 'browser_search' }], tool_choice: 'required', max_completion_tokens: 2048,
  }, signal);
  const text = (await res.json()).choices?.[0]?.message?.content || '';
  return text.replace(/【[^】]*】/g, '').slice(0, 4000) || 'No results';
}

module.exports = {
  BASE,
  async test(key) {
    const signal = AbortSignal.timeout(40_000);
    const list = await (await request(`${BASE}/models`, { headers: headers(key), signal })).json();
    const models = list.data.map((m) => m.id).filter((id) => /gpt-oss|llama-3\.3|qwen/.test(id) && !/guard/.test(id)).sort();
    const model = [MAIN, SMALL].find((m) => models.includes(m)) || models[0];
    if (!model) throw new ApiError('nomodel');
    await post(key, { model, ...reasoning(model), messages: [{ role: 'user', content: 'Reply with: ok' }], max_completion_tokens: 200 }, signal).then((r) => r.text());
    return { models, model };
  },

  async *chat({ key, model, system, history, tools, runTool, signal, plain }) {
    // Conversa curta de propósito: o plano grátis só dá 8000 tokens por minuto.
    const messages = [{ role: 'system', content: system }, ...history.slice(-12).map((m) => ({ role: m.role, content: m.text }))];
    const toolDefs = [SEARCH_TOOL, ...tools].map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.parameters } }));
    for (let round = 0; round < 8; round++) {
      const res = await postWithSpare(key, model, { messages, ...(plain ? {} : { tools: toolDefs }), stream: true, max_completion_tokens: 2048 }, signal);
      const calls = [];
      let content = '';
      for await (const ev of sse(res)) {
        if (ev.error) throw new ApiError('other', ev.error.message);
        const d = ev.choices?.[0]?.delta;
        if (d?.content) { content += d.content; yield { text: d.content }; }
        for (const c of d?.tool_calls || []) {
          const call = (calls[c.index] ||= { id: '', type: 'function', function: { name: '', arguments: '' } });
          if (c.id) call.id = c.id;
          if (c.function?.name) call.function.name += c.function.name;
          if (c.function?.arguments) call.function.arguments += c.function.arguments;
        }
      }
      const real = calls.filter(Boolean);
      if (!real.length) return;
      messages.push({ role: 'assistant', content, tool_calls: real });
      if (real.some((c) => c.function.name === 'web_search')) yield { searching: true };
      messages.push(...await Promise.all(real.map(async (c) => {
        let text;
        try {
          const args = JSON.parse(c.function.arguments || '{}');
          text = c.function.name === 'web_search' ? await search(key, String(args.query), signal) : (await runTool(c.function.name, args)).text;
        } catch (e) {
          if (signal?.aborted || e.code === 'ratelimit') throw e;
          text = `Error: ${e.message}`;
        }
        return { role: 'tool', tool_call_id: c.id, content: text };
      })));
      yield { break: true };
    }
  },
};
