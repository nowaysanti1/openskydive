'use strict';
/* Primeira abertura em três passos: quem és, que IA usas, e se o microfone e o reconhecimento de fala estão prontos. */
let step = 1, speechAsked = false, guideMic = null;
const speech = {}; // transferência de cada modelo: { fast: 40, accurate: 100 }
const speechLeft = () => Object.entries(speech).find(([, p]) => typeof p === 'number' && p < 100);
function renderGuide() {
  $('setup').dataset.step = first ? step : 0; $('guide').hidden = !first; $('guide-back').hidden = !first || step === 1; if (!first) return;
  $('guide-step').textContent = t('guideStep', step); $('guide-title').textContent = t(`guide${step}`); $('continue').textContent = t(step === 3 ? 'guideStart' : 'continue');
  if (step !== 2) $('continue').disabled = false;
  if (step === 3) { $('guide-wake').value = config.wakeWord === 'custom' ? 'openskydive' : config.wakeWord; $('guide-say').textContent = t('guideSay', wakePhrase()); renderSpeech(); }
}
function renderSpeech() {
  const left = speechLeft(), bar = $('guide-speech'); bar.hidden = speech.done && !left; if (left) bar.value = left[1]; else bar.removeAttribute('value');
  $('guide-speech-text').textContent = speech.failed ? t('e_localstt') : left ? t(left[0] === 'accurate' ? 'speechBetter' : 'speechFirst', left[1]) : t(speech.done ? 'speechReady' : 'speechLoading');
  $('guide-speech-text').className = `result ${speech.failed ? 'bad' : speech.done && !left ? 'ok' : ''}`;
}
async function prepareSpeech() { if (speechAsked) return; speechAsked = true; const ok = await sky.warmUp().catch(() => false); if (ok) speech.done = true; else { speech.failed = true; speechAsked = false; } renderGuide(); }
async function goStep(n) {
  endGuideMic(); step = n; if (n === 3) prepareSpeech(); renderSetup(); $('setup').scrollTop = 0; $('guide-title').focus();
}
// Devolve true se o botão Continuar só mudou de passo.
async function guideNext() {
  if (!first || step === 3) { endGuideMic(); return false; }
  if (step === 2 && config.provider !== chosen && usable()) config = await sky.settings({ provider: chosen });
  await goStep(step + 1); return true;
}
$('guide-back').addEventListener('click', () => goStep(step - 1));
$('guide-wake').addEventListener('change', (e) => change({ wakeWord: e.target.value }));
function endGuideMic() { if (!guideMic) return; clearInterval(guideMic.clock); guideMic.stream?.getTracks().forEach((x) => x.stop()); guideMic.ctx.close(); guideMic = null; $('guide-meter').value = 0; $('guide-mic').disabled = false; }
$('guide-mic').addEventListener('click', async () => {
  if (guideMic) return; const mine = guideMic = { ctx: new AudioContext() }, say = (key, kind = '') => { $('guide-mic-result').textContent = t(key); $('guide-mic-result').className = `result ${kind}`; }; $('guide-mic').disabled = true; say('micSpeak');
  try {
    mine.stream = await openMic(); if (guideMic !== mine) return mine.stream.getTracks().forEach((x) => x.stop());
    const a = mine.ctx.createAnalyser(), v = new Float32Array(a.fftSize = 2048), until = Date.now() + 5000; let best = 0; mine.ctx.createMediaStreamSource(mine.stream).connect(a);
    mine.clock = setInterval(() => { a.getFloatTimeDomainData(v); const now = Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length); best = Math.max(best, now); $('guide-meter').value = Math.min(1, Math.sqrt(now) * 1.8); if (Date.now() > until) { endGuideMic(); say(best > 0.02 ? 'micGood' : best > 0.004 ? 'micWeak' : 'micNone', best > 0.02 ? 'ok' : 'bad'); } }, 60);
  } catch { endGuideMic(); say('e_mic', 'bad'); }
});
sky.onEvent(({ type, data }) => { if (type === 'download') { speech[data.size || 'accurate'] = data.pct; if (config && first && step === 3) renderSpeech(); else if (config) render(); } else if (type === 'error' && data.code === 'localstt') { for (const k in speech) delete speech[k]; speech.failed = true; if (config && first && step === 3) renderSpeech(); } });
