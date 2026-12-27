'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { shortenFile } = require('./onnxshort');
const RATE = 16000;
const windowFor = (seconds) => Math.max(10, seconds + 1.5);
// Às vezes o Whisper fica preso a repetir as mesmas palavras.
const looped = (text) => /(.{3,}?)(?:\1){3,}/.test(text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' '));
// Quanto mais “português” do que “inglês” o som parece (negativo: mais inglês). Inglês verdadeiro dá valores muito baixos; português com ruído, eco ou voz grossa
// fica perto do zero. Por isso, na dúvida fica a língua em que se vinha a falar. near: 'pt', 'en' ou null (sem preferência, como no tradutor).
const pickLang = (margin, near = null) => (margin > (near === 'pt' ? -2 : 0) ? 'pt' : 'en');
// Do que se costuma falar: com este contexto acerta em mais palavras. São só nomes, nunca ordens: com ruído, o Whisper às vezes repete-o.
const CONTEXT = { pt: ' Uma conversa sobre o Chrome, o Spotify, o YouTube, o Bloco de Notas, a página, o ficheiro, o volume, a memória e as horas.', en: ' A conversation about Chrome, Spotify, YouTube, Notepad, the page, the file, the volume, the memory and the time.' };
const words = (s) => s.toLowerCase().match(/\p{L}+/gu) || [];
// Cinco palavras seguidas do contexto: não foi a pessoa que as disse.
const echoes = (text, l) => { const w = words(text), c = ` ${words(CONTEXT[l]).join(' ')} `; return w.some((_, i) => i + 5 <= w.length && c.includes(` ${w.slice(i, i + 5).join(' ')} `)); };
const DOUBT = -1.2; // abaixo disto as palavras são quase sempre inventadas
// Média do log da probabilidade das palavras a partir de uma posição.
function confidence(logits, ids, from) {
  const size = logits.dims[2]; let sum = 0;
  for (let i = from; i < ids.length; i++) {
    const row = logits.data.subarray((i - 1) * size, i * size); let max = -Infinity, z = 0;
    for (const v of row) if (v > max) max = v;
    for (const v of row) z += Math.exp(v - max);
    sum += row[ids[i]] - max - Math.log(z);
  }
  return ids.length > from ? sum / (ids.length - from) : -Infinity;
}
const SIZES = { fast: 'onnx-community/whisper-base', accurate: 'onnx-community/whisper-small' };

async function createWhisper(size, cacheDir, onProgress) {
  const { env, WhisperForConditionalGeneration, AutoProcessor, Tensor } = await import('@huggingface/transformers');
  env.cacheDir = cacheDir;
  const files = new Map();
  let last = -1;
  const progress_callback = (p) => {
    if (p.status !== 'progress' || !p.total) return;
    files.set(p.file, [p.loaded, p.total]);
    let loaded = 0, total = 0;
    for (const [l, t] of files.values()) { loaded += l; total += t; }
    const pct = Math.floor((loaded / total) * 100);
    if (pct !== last) { last = pct; onProgress(pct); }
  };
  const id = SIZES[size];
  const processor = await AutoProcessor.from_pretrained(id, { progress_callback });
  const load = () => WhisperForConditionalGeneration.from_pretrained(id, {
    // Sem reserva de memória no pequeno poupa ~150 MB sem ficar mais lento; no grande ficava 1 s mais lento.
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' }, device: 'cpu', progress_callback, session_options: { logSeverityLevel: 3, enableCpuMemArena: size !== 'fast' },
  });
  const file = path.join(cacheDir, ...id.split('/'), 'onnx', 'encoder_model_quantized.onnx'), had = fs.existsSync(file);
  let short = had && shortenFile(file);
  let model = await load();
  if (!had && fs.existsSync(file)) { await model.dispose(); short = shortenFile(file); model = await load(); } // acabado de descarregar
  onProgress(100);
  // Sem isto o generate() ignora o encoder_outputs e repete o passo mais lento.
  model.forward_params = [...model.forward_params, 'encoder_outputs'];
  const cfg = model.generation_config;

  // O Whisper lê janelas de 30 s. Uma frase curta não precisa de tanto: lê-se o som e uma folga.
  async function encode(pcm, seconds) {
    const max_length = short ? Math.min(30, Math.ceil(seconds || windowFor(pcm.length / RATE))) * RATE : null;
    const inputs = await processor.feature_extractor(pcm, { max_length });
    const { encoder_outputs } = await model._prepare_encoder_decoder_kwargs_for_generation({
      inputs_tensor: inputs.input_features,
      model_inputs: { input_features: inputs.input_features },
      model_input_name: 'input_features',
      generation_config: cfg,
    });
    return { inputs, encoder_outputs };
  }

  const ints = (ids) => new Tensor('int64', ids.map(BigInt), [1, ids.length]);
  const head = (l) => [cfg.decoder_start_token_id, cfg.lang_to_id[`<|${l}|>`], cfg.task_to_id.transcribe, cfg.no_timestamps_token_id];
  const before = Object.fromEntries(Object.entries(CONTEXT).map(([l, text]) => [l, [...processor.tokenizer.encode('<|startofprev|>', { add_special_tokens: false }), ...processor.tokenizer.encode(text, { add_special_tokens: false }), ...head(l)]]));

  // lang: 'pt', 'en' ou null (decide entre os dois a partir do áudio; near desempata). doubt: provavelmente percebeu mal.
  async function transcribe(pcm, lang, near = null, seconds) {
    const { inputs, encoder_outputs } = await encode(pcm, seconds);
    let language = lang;
    if (!language) {
      const { logits } = await model({ encoder_outputs, decoder_input_ids: ints([cfg.decoder_start_token_id]) });
      language = pickLang(logits.data[cfg.lang_to_id['<|pt|>']] - logits.data[cfg.lang_to_id['<|en|>']], near);
    }
    const start = before[language], out = await model.generate({ ...inputs, encoder_outputs, language, task: 'transcribe', max_new_tokens: 200, decoder_input_ids: start });
    const ids = Array.from(out.data, Number), text = processor.tokenizer.decode(ids.slice(start.length), { skip_special_tokens: true }).trim();
    if (short && !seconds && looped(text)) return transcribe(pcm, lang, near, 30);
    const { logits } = await model({ encoder_outputs, decoder_input_ids: ints(ids) }), score = confidence(logits, ids, start.length);
    return { text, lang: language, score, doubt: score < DOUBT || looped(text) || echoes(text, language) };
  }

  // Quão provável é a frase ser o início do que se ouviu (média do log da probabilidade por token).
  // Tolera muito melhor o sotaque do que comparar texto transcrito.
  async function phraseScore(pcm, phrase, seconds) {
    const { encoder_outputs } = await encode(pcm, seconds);
    const tokens = processor.tokenizer.encode(` ${phrase}`, { add_special_tokens: false });
    let best = -Infinity;
    for (const l of ['pt', 'en']) {
      const ids = [cfg.decoder_start_token_id, cfg.lang_to_id[`<|${l}|>`], cfg.task_to_id.transcribe, cfg.no_timestamps_token_id, ...tokens];
      const { logits } = await model({ encoder_outputs, decoder_input_ids: new Tensor('int64', ids.map(BigInt), [1, ids.length]) });
      const size = logits.dims[2];
      let sum = 0;
      tokens.forEach((tok, i) => {
        const row = logits.data.subarray((3 + i) * size, (4 + i) * size);
        let max = -Infinity, z = 0;
        for (const v of row) if (v > max) max = v;
        for (const v of row) z += Math.exp(v - max);
        sum += row[tok] - max - Math.log(z);
      });
      best = Math.max(best, sum / tokens.length);
    }
    return best;
  }
  return { transcribe, phraseScore };
}
module.exports = { createWhisper, pickLang, echoes, SIZES, windowFor, looped };
