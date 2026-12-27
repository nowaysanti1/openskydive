'use strict';
const { ApiError, request, sse } = require('./http');
const BASE = 'https://generativelanguage.googleapis.com/v1beta';
const PREFERRED = ['gemini-flash-latest', 'gemini-3.8-flash', 'gemini-3.6-flash'];
const headers = (key) => ({ 'x-goog-api-key': key, 'Content-Type': 'application/json' });

module.exports = {
  BASE, headers,
  async test(key) {
    const signal = AbortSignal.timeout(40_000);
    const list = await (await request(`${BASE}/models?pageSize=1000`, { headers: headers(key), signal })).json();
    // Pesquisa + ferramentas no mesmo pedido só existe a partir do Gemini 3.
    const models = (list.models || [])
      .filter((m) => m.supportedGenerationMethods?.includes('generateContent'))
      .map((m) => m.name.replace('models/', ''))
      .filter((n) => /^gemini-(([3-9]|\d\d)[.-]|(flash|pro)(-lite)?-latest|helium)/.test(n) && !/tts|image|live|audio|embedding|transcribe|computer|robotics/.test(n));
    const model = PREFERRED.find((p) => models.includes(p)) || models[0];
    if (!model) throw new ApiError('nomodel');
    await request(`${BASE}/models/${model}:generateContent`, {
      method: 'POST', headers: headers(key), signal,
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: 'Reply with: ok' }] }] }),
    }).then((r) => r.text());
    return { models, model };
  },

  async *chat({ key, model, system, history, tools, runTool, signal, plain }) {
    const contents = history.map((m) => ({ role: m.role === 'assistant' ? 'model' : 'user', parts: [{ text: m.text }] }));
    const functionDeclarations = tools.map((t) => {
      const d = { name: t.name, description: t.description };
      if (Object.keys(t.parameters.properties).length) d.parametersJsonSchema = t.parameters;
      return d;
    });
    for (let round = 0; round < 10; round++) {
      const res = await request(`${BASE}/models/${model}:streamGenerateContent?alt=sse`, {
        method: 'POST', headers: headers(key), signal,
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents,
          ...(plain ? {} : { tools: [{ googleSearch: {} }, { functionDeclarations }],
            toolConfig: { includeServerSideToolInvocations: true, functionCallingConfig: { mode: 'VALIDATED' } } }),
        }),
      });
      const parts = []; // devolvidas tal como vieram, por causa das thoughtSignature
      for await (const ev of sse(res)) {
        if (ev.promptFeedback?.blockReason) throw new ApiError('refusal', ev.promptFeedback.blockReason);
        for (const p of ev.candidates?.[0]?.content?.parts || []) {
          parts.push(p);
          if (p.text && !p.thought) yield { text: p.text };
          else if (p.toolCall) yield { searching: true };
        }
      }
      const calls = parts.filter((p) => p.functionCall);
      if (!calls.length) return;
      contents.push({ role: 'model', parts });
      contents.push({
        role: 'user',
        parts: await Promise.all(calls.map(async ({ functionCall: c }) => {
          const r = await runTool(c.name, c.args || {});
          return { functionResponse: { name: c.name, id: c.id, response: { result: r.text } } };
        })),
      });
      yield { break: true };
    }
  },
};
