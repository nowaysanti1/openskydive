'use strict';
// Corre num processo à parte. argv[2] = 'vad' (deteção de fala) ou 'stt' (Whisper local).
const [, , role, resource] = process.argv;
const port = process.parentPort;
const send = (m) => port.postMessage(m);

if (role === 'vad') startVad(); else startStt();

function startVad() {
  const ort = require('onnxruntime-node');
  const { Segmenter } = require('./vad');
  const { createVad } = require('./silero');
  const seg = new Segmenter((type, pcm) => send({ type, pcm }));
  let queue = createVad(ort, resource).then((vad) => { send({ type: 'ready' }); return vad; });
  queue.catch((e) => send({ type: 'error', error: e.message }));
  port.on('message', ({ data }) => {
    queue = queue.then(async (vad) => {
      if (data.type === 'frame') seg.push(data.frame, await vad.run(data.frame));
      else if (data.type === 'guard') seg.guarded = data.on;
      else if (data.type === 'level') seg.level = data.level;
      else if (data.type === 'reset') { seg.reset(); vad.reset(); }
      return vad;
    });
    queue.catch((e) => send({ type: 'error', error: e.message }));
  });
}

function startStt() {
  const { createWhisper } = require('./whisper');
  const engines = new Map();
  const get = (size) => {
    if (!engines.has(size)) {
      const p = createWhisper(size, resource, (pct) => send({ type: 'progress', pct }));
      p.catch(() => engines.delete(size));
      engines.set(size, p);
    }
    return engines.get(size);
  };
  let queue = Promise.resolve();
  port.on('message', ({ data }) => {
    queue = queue.then(async () => {
      try {
        const engine = await get(data.size);
        send({ type: 'result', id: data.id, value: !data.pcm ? null : data.phrase ? await engine.phraseScore(data.pcm, data.phrase) : await engine.transcribe(data.pcm, data.lang) });
      } catch (e) {
        send({ type: 'result', id: data.id, error: e.message });
      }
    });
  });
}
