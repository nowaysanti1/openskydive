'use strict';
// Corre num processo à parte. argv[2] = 'vad' (deteção de fala), 'stt' (Whisper local) ou 'voice' (comparar vozes).
const [, , role, resource] = process.argv;
const port = process.parentPort;
const send = (m) => port.postMessage(m);

if (role === 'vad') startVad(); else if (role === 'voice') startVoice(); else startStt();

function startVoice() {
  const { createVoiceId } = require('./voiceid');
  let queue = createVoiceId(require('onnxruntime-node'), resource); queue.catch(() => {});
  port.on('message', ({ data }) => {
    queue = queue.then(async (v) => { try { send({ id: data.id, value: await v.print(data.pcm) }); } catch (e) { send({ id: data.id, error: e.message }); } return v; });
    queue.catch((e) => send({ id: data.id, error: e.message }));
  });
}

function startVad() {
  const ort = require('onnxruntime-node');
  const { Segmenter, loudness } = require('./vad');
  const { createVad } = require('./silero');
  const seg = new Segmenter((type, pcm, extra) => send(type === 'sample' ? { type, pcm, at: extra } : { type, pcm, calm: extra }));
  let failed = false; // avisa uma vez e continua: um bloco estragado não pode parar a deteção para sempre
  let queue = createVad(ort, resource).then((vad) => { send({ type: 'ready' }); return vad; });
  queue.catch((e) => send({ type: 'error', error: e.message }));
  port.on('message', ({ data }) => {
    queue = queue.then(async (vad) => {
      if (data.type === 'frame') { try { seg.push(data.frame, await vad.run(data.frame)); } catch (e) { vad.reset(); if (!failed) { failed = true; send({ type: 'error', error: e.message }); } } }
      else if (data.type === 'measure') { // volume da voz num teste curto; o som não sai daqui nem é guardado
        vad.reset(); const spoken = [];
        for (let i = 0; i + 512 <= data.pcm.length; i += 512) { const f = data.pcm.slice(i, i + 512); if (await vad.run(f) > 0.6) spoken.push(f); }
        vad.reset(); seg.reset();
        send({ type: 'measured', id: data.id, value: spoken.length < 25 ? 0 : loudness(seg.pcm(spoken)) });
      }
      else if (data.type === 'guard') seg.guarded = data.on;
      else if (data.type === 'level') { seg.level = data.level; seg.near = data.near || 0; seg.sampling = !!data.sample; }
      else if (data.type === 'reset') { seg.reset(); vad.reset(); }
      return vad;
    });
    queue.catch(() => {});
  });
}

function startStt() {
  const { createWhisper } = require('./whisper');
  const engines = new Map();
  const get = (size) => {
    if (!engines.has(size)) {
      const p = createWhisper(size, resource, (pct) => send({ type: 'progress', pct, size }));
      p.catch(() => engines.delete(size));
      engines.set(size, p);
    }
    return engines.get(size);
  };
  let queue = Promise.resolve();
  const dropped = new Set(); // adiantamentos que deixaram de ser precisos
  port.on('message', ({ data }) => {
    if (data.drop) { dropped.add(data.drop); return; }
    queue = queue.then(async () => {
      if (dropped.delete(data.id)) { send({ type: 'result', id: data.id, value: { text: '' } }); return; }
      try {
        const engine = await get(data.size);
        send({ type: 'result', id: data.id, value: !data.pcm ? null : data.phrase ? await engine.phraseScore(data.pcm, data.phrase) : await engine.transcribe(data.pcm, data.lang, data.near) });
      } catch (e) {
        send({ type: 'result', id: data.id, error: e.message });
      }
    });
  });
}
