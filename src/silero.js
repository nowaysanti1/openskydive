'use strict';
const CONTEXT = 64;
const FRAME = 512;

// Silero VAD v5 a 16 kHz: cada chamada leva 64 amostras de contexto + 512 novas.
async function createVad(ort, modelPath) {
  const session = await ort.InferenceSession.create(modelPath, { intraOpNumThreads: 1, interOpNumThreads: 1 });
  const sr = new ort.Tensor('int64', BigInt64Array.from([16000n]), []);
  let state, context;
  const reset = () => {
    state = new ort.Tensor('float32', new Float32Array(2 * 128), [2, 1, 128]);
    context = new Float32Array(CONTEXT);
  };
  reset();
  return {
    reset,
    async run(frame) {
      const input = new Float32Array(CONTEXT + FRAME);
      input.set(context);
      input.set(frame, CONTEXT);
      context = input.slice(FRAME);
      const out = await session.run({ input: new ort.Tensor('float32', input, [1, input.length]), state, sr });
      state = out.stateN;
      return out.output.data[0];
    },
  };
}
module.exports = { createVad, FRAME };
