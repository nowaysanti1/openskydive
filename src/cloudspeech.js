'use strict';
const { request, ApiError } = require('./providers/http');
const { encodeWav } = require('./text');
const gemini = require('./providers/gemini');

const form = (fields, wav) => {
  const f = new FormData();
  for (const [k, v] of fields) f.append(k, v);
  f.append('file', new Blob([wav], { type: 'audio/wav' }), 'fala.wav');
  return f;
};
const limit = (signal, ms) => (signal ? AbortSignal.any([signal, AbortSignal.timeout(ms)]) : AbortSignal.timeout(ms));

// lang: 'pt' | 'en' | null (automático)
const transcribe = {
  async groq({ key, pcm, lang, hint, signal }) {
    const fields = [['model', 'whisper-large-v3-turbo'], ['temperature', '0'], ...(lang ? [['language', lang]] : []), ...(hint ? [['prompt', `${hint}, abre o Spotify.`]] : [])];
    const r = await request('https://api.groq.com/openai/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form(fields, encodeWav(pcm)), signal: limit(signal, 20_000),
    });
    return (await r.json()).text;
  },
  async openai({ key, pcm, lang, signal }) {
    const fields = [['model', 'gpt-transcribe'], ...(lang ? [lang] : ['pt', 'en']).map((l) => ['languages[]', l])];
    const r = await request('https://api.openai.com/v1/audio/transcriptions', {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form(fields, encodeWav(pcm)), signal: limit(signal, 20_000),
    });
    return (await r.json()).text;
  },
  async grok({ key, pcm, lang, signal }) {
    const r = await request('https://api.grok.com/v1/stt', {
      method: 'POST', headers: { Authorization: `Bearer ${key}` }, body: form(lang ? [['language', lang]] : [], encodeWav(pcm)), signal: limit(signal, 20_000),
    });
    return (await r.json()).text;
  },
  async gemini({ key, model, pcm, lang, signal }) {
    const which = lang ? { pt: 'European Portuguese', en: 'English' }[lang] : 'European Portuguese, English, or a mix of both';
    const r = await request(`${gemini.BASE}/models/${model}:generateContent`, {
      method: 'POST', headers: gemini.headers(key), signal: limit(signal, 20_000),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [
        { inlineData: { mimeType: 'audio/wav', data: encodeWav(pcm).toString('base64') } },
        { text: `Transcribe this recording word for word. The speech is in ${which}. Do not translate and do not answer it. Output only the transcript, or nothing if there is no speech.` },
      ] }] }),
    });
    const parts = (await r.json()).candidates?.[0]?.content?.parts || [];
    return parts.filter((p) => !p.thought).map((p) => p.text || '').join('').trim();
  },
};

// A primeira é a de origem.
const VOICES = { openai: ['cedar', 'marin', 'alloy', 'coral', 'nova', 'onyx', 'sage', 'shimmer'], grok: ['rex', 'ara', 'eve', 'leo', 'sal'], gemini: ['Charon', 'Puck', 'Kore', 'Fenrir', 'Aoede', 'Leda'] };
const speak = {
  async openai({ key, text, lang, voice, signal }) {
    const r = await request('https://api.openai.com/v1/audio/speech', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: limit(signal, 20_000),
      body: JSON.stringify({ model: 'gpt-4o-mini-tts', voice: voice || VOICES.openai[0], input: text, response_format: 'wav',
        instructions: lang === 'pt' ? 'Fala em português europeu, calmo, claro e simpático.' : 'Speak calmly, clearly and warmly.' }),
    });
    return Buffer.from(await r.arrayBuffer());
  },
  async grok({ key, text, lang, voice, signal }) {
    const r = await request('https://api.grok.com/v1/tts', {
      method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, signal: limit(signal, 20_000),
      body: JSON.stringify({ text, voice_id: voice || VOICES.grok[0], language: lang === 'pt' ? 'pt-PT' : 'en' }),
    });
    return Buffer.from(await r.arrayBuffer());
  },
  async gemini({ key, text, voice, signal }) {
    const r = await request(`${gemini.BASE}/models/gemini-3.8-flash-lite-tts:generateContent`, {
      method: 'POST', headers: gemini.headers(key), signal: limit(signal, 20_000),
      body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text }] }],
        generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { voice: voice || VOICES.gemini[0] } } } }),
    });
    const data = (await r.json()).candidates?.[0]?.content?.parts?.find((p) => p.inlineData)?.inlineData?.data;
    if (!data) throw new ApiError('other', 'no audio');
    return Buffer.from(data, 'base64');
  },
};
module.exports = { transcribe, speak, VOICES };
