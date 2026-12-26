'use strict';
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
  const model = await WhisperForConditionalGeneration.from_pretrained(id, {
    dtype: { encoder_model: 'q8', decoder_model_merged: 'q8' }, device: 'cpu', progress_callback,
  });
  onProgress(100);
  // Sem isto o generate() ignora o encoder_outputs e repete o passo mais lento.
  model.forward_params = [...model.forward_params, 'encoder_outputs'];
  const cfg = model.generation_config;

  async function encode(pcm) {
    const inputs = await processor(pcm);
    const { encoder_outputs } = await model._prepare_encoder_decoder_kwargs_for_generation({
      inputs_tensor: inputs.input_features,
      model_inputs: { input_features: inputs.input_features },
      model_input_name: 'input_features',
      generation_config: cfg,
    });
    return { inputs, encoder_outputs };
  }

  // lang: 'pt', 'en' ou null (decide entre os dois a partir do áudio).
  async function transcribe(pcm, lang) {
    const { inputs, encoder_outputs } = await encode(pcm);
    let language = lang;
    if (!language) {
      const start = new Tensor('int64', [BigInt(cfg.decoder_start_token_id)], [1, 1]);
      const { logits } = await model({ encoder_outputs, decoder_input_ids: start });
      language = logits.data[cfg.lang_to_id['<|pt|>']] > logits.data[cfg.lang_to_id['<|en|>']] ? 'pt' : 'en';
    }
    const ids = await model.generate({ ...inputs, encoder_outputs, language, task: 'transcribe', max_new_tokens: 200 });
    return { text: processor.batch_decode(ids, { skip_special_tokens: true })[0].trim(), lang: language };
  }

  // Quão provável é a frase ser o início do que se ouviu (média do log da probabilidade por token).
  // Tolera muito melhor o sotaque do que comparar texto transcrito.
  async function phraseScore(pcm, phrase) {
    const { encoder_outputs } = await encode(pcm);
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
module.exports = { createWhisper, SIZES };
