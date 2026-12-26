'use strict';
const GB = 2 ** 30;
const RESERVE = 1 * GB;   // para o Windows e o reconhecimento de fala não ficarem sem memória
const SLOW = 4;           // segundos: acima disto uma resposta curta já parece lenta a falar
const VIRTUAL = /basic (display|render)|remote|virtual|parsec|meta /i;

// Compara o PC com o que o modelo pediu quando foi medido. `speed` são os valores medidos neste PC, se já houver.
function assess(pc, model, speed) {
  const memory = speed?.memory || model.memory || model.download * 0.9;
  const gpu = pc.gpus.filter((g) => !VIRTUAL.test(g.name)).sort((a, b) => b.memory - a.memory)[0] || null;
  const dedicated = !!gpu && gpu.memory >= memory + RESERVE && !/intel.*(hd|uhd|iris)|radeon\(tm\) graphics/i.test(gpu.name);
  const reasons = [];
  if (!dedicated && pc.free + (pc.loaded || 0) < memory + RESERVE) reasons.push('memory');
  if (!model.installed && pc.disk < model.download + 2 * GB) reasons.push('disk');
  if (speed ? speed.reply > SLOW : !dedicated) reasons.push(speed ? 'slow' : 'nogpu');
  return { ok: !reasons.length, reasons, need: memory + RESERVE, gpu: gpu?.name || null };
}
module.exports = { assess, GB, SLOW };
