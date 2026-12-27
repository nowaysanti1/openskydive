'use strict';
class ApiError extends Error {
  constructor(code, detail, status, wait) { super(detail || code); this.code = code; this.status = status; this.wait = wait; }
}

function classify(status, text) {
  if (/insufficient_quota|credit|billing|licen[sc]e|spending limit/i.test(text)) return 'nocredit';
  if (status === 401 || /api[ _]key (not valid|provided)|API_KEY_INVALID|incorrect api key/i.test(text)) return 'invalid';
  if (status === 403) return 'forbidden';
  if (status === 429) return 'ratelimit';
  return 'other';
}

async function request(url, options = {}) {
  let res;
  try {
    res = await fetch(url, options);
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new ApiError(e.name === 'TimeoutError' ? 'timeout' : 'network', e.cause?.message || e.message);
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    let detail = text;
    try { const j = JSON.parse(text); detail = j.error?.message || j.error || j.message || text; } catch {}
    throw new ApiError(classify(res.status, text), String(detail).slice(0, 300), res.status, Number(res.headers.get('retry-after')) || undefined);
  }
  return res;
}

// A ligação pode cair a meio da resposta.
async function* body(res) {
  try { yield* res.body; } catch (e) { throw e.name === 'AbortError' ? e : new ApiError(e.name === 'TimeoutError' ? 'timeout' : 'network', e.cause?.message || e.message); }
}
async function* sse(res) {
  const decoder = new TextDecoder();
  let buf = '';
  for await (const chunk of body(res)) {
    buf += decoder.decode(chunk, { stream: true }).replace(/\r/g, '');
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const data = buf.slice(0, i).split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      buf = buf.slice(i + 2);
      if (data && data !== '[DONE]') yield JSON.parse(data);
    }
  }
}
module.exports = { ApiError, request, sse, classify };
