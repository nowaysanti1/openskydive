'use strict';
// OpenAI e Grok usam o mesmo formato (Responses API).
const { ApiError, request, sse } = require('./http');

function createResponsesProvider({ base, preferred, modelFilter, extra = {} }) {
  const headers = (key) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });
  return {
    async test(key) {
      const signal = AbortSignal.timeout(40_000);
      const list = await (await request(`${base}/models`, { headers: headers(key), signal })).json();
      const models = list.data.map((m) => m.id).filter(modelFilter).sort().reverse();
      const model = preferred.find((p) => models.includes(p)) || models[0];
      if (!model) throw new ApiError('nomodel');
      await request(`${base}/responses`, {
        method: 'POST', headers: headers(key), signal,
        body: JSON.stringify({ model, input: 'Reply with: ok', max_output_tokens: 500, store: false }),
      }).then((r) => r.text());
      return { models, model };
    },

    async *chat({ key, model, system, history, tools, runTool, signal, plain }) {
      const input = history.map((m) => ({ role: m.role, content: m.text }));
      const toolDefs = [
        { type: 'web_search' },
        ...tools.map((t) => ({ type: 'function', name: t.name, description: t.description, parameters: t.parameters, ...(t.external ? { strict: false } : {}) })),
      ];
      for (let round = 0; round < 10; round++) {
        const res = await request(`${base}/responses`, {
          method: 'POST', headers: headers(key), signal,
          body: JSON.stringify({
            model, instructions: system, input, ...(plain ? {} : { tools: toolDefs }), stream: true, store: false,
            include: ['reasoning.encrypted_content'], ...extra,
          }),
        });
        let output = null;
        for await (const ev of sse(res)) {
          if (ev.type === 'response.output_text.delta') yield { text: ev.delta };
          else if (ev.type === 'response.output_item.added' && ev.item?.type === 'web_search_call') yield { searching: true };
          else if (ev.type === 'response.completed' || ev.type === 'response.incomplete') output = ev.response.output;
          else if (ev.type === 'response.failed') throw new ApiError('other', ev.response?.error?.message);
          else if (ev.type === 'error') throw new ApiError('other', ev.message || ev.error?.message);
        }
        if (!output) throw new ApiError('network', 'stream ended early');
        const calls = output.filter((o) => o.type === 'function_call' && o.status !== 'incomplete');
        if (!calls.length) return;
        input.push(...output);
        const results = await Promise.all(calls.map(async (c) => {
          let r;
          try { r = await runTool(c.name, JSON.parse(c.arguments || '{}')); } catch (e) { r = { text: e.message }; }
          return { type: 'function_call_output', call_id: c.call_id, output: r.text };
        }));
        input.push(...results);
        yield { break: true };
      }
    },
  };
}
module.exports = { createResponsesProvider };
