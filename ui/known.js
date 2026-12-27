'use strict';
/* Vozes conhecidas: aprender lendo frases, repetir, apagar e testar. O som vai para o processo da app, que só guarda a impressão da voz. */
let known = { people: [], only: false, learning: null, max: 5 }, reading = null;
function renderKnown() {
  const { people, only, learning: l, max, result: r, error } = known;
  $('known-only').checked = only; $('known-only').disabled = !people.length;
  $('known-only-hint').textContent = t(!people.length ? 'knownNone' : only ? 'knownOnlyOn' : 'knownOnlyOff');
  $('known-list').replaceChildren(...people.map((p) => make('li', {}, make('span', { textContent: p.name }), make('span', { className: 'buttons' },
    iconButton('mic', 'tip_knownAgain', p.name, () => startReading('start', { id: p.id, agreed: true })), iconButton('trash', 'tip_knownRemove', p.name, () => knownDo('remove', p.id))))));
  $('known-form').hidden = !!l; $('known-read').hidden = !l; $('known-test').hidden = !people.length;
  $('known-start').disabled = !$('known-agree').checked || people.length >= max;
  if (l) {
    $('known-step').textContent = l.mode === 'test' ? t('knownTestNow') : t('knownStep', l.step + 1, l.total, l.name);
    $('known-text').textContent = l.mode === 'test' ? '' : `“${l.text}”`; $('known-skip').hidden = !l.canSkip;
  }
  const text = error ? t(`known_${error}`) : l ? (l.note ? t(`known_${l.note}`) : '') : r ? t(`known_${r.code}`, r.name || '', r.other ?? r.pct ?? '') : '';
  $('known-result').textContent = text; $('known-result').className = `result ${!error && r && ['learned', 'match'].includes(r.code) && !l ? 'ok' : text ? 'bad' : ''}`;
  if (!l) closeReading();
}
const knownDo = async (action, v) => { known = await sky.known(action, v); renderKnown(); labelTips(); return known; };
function closeReading() { const r = reading; reading = null; if (!r) return; clearInterval(r.clock); r.stream?.getTracks().forEach((x) => x.stop()); r.ctx.close(); $('known-meter').value = 0; }
function stopReading() { if (reading || known.learning) { closeReading(); knownDo('stop'); } }
async function startReading(action, v) {
  stopMicTest(); await knownDo(action, v); if (!known.learning) return;
  const mine = reading = { ctx: new AudioContext({ sampleRate: 16000 }), stream: null, clock: 0 };
  try {
    await mine.ctx.audioWorklet.addModule('mic-worklet.js'); const stream = await openMic();
    if (reading !== mine) { stream.getTracks().forEach((x) => x.stop()); return; }
    mine.stream = stream; const gain = mine.ctx.createGain(), node = new AudioWorkletNode(mine.ctx, 'framer', { numberOfOutputs: 0 }); gain.gain.value = micGain();
    let level = 0; node.port.onmessage = (e) => { if (reading !== mine) return; let s = 0; for (const x of e.data) s += x * x; level = Math.sqrt(s / 512); sky.frame(e.data); };
    mine.ctx.createMediaStreamSource(stream).connect(gain); gain.connect(node);
    mine.clock = setInterval(() => { $('known-meter').value = Math.min(1, Math.sqrt(level) * 1.8); }, 60);
  } catch { stopReading(); $('known-result').textContent = t('e_mic'); $('known-result').className = 'result bad'; }
}
$('known-agree').addEventListener('change', renderKnown);
$('known-only').addEventListener('change', (e) => knownDo('only', e.target.checked));
$('known-form').addEventListener('submit', async (e) => { e.preventDefault(); await startReading('start', { name: $('known-name').value, agreed: $('known-agree').checked }); if (known.learning) { $('known-name').value = ''; $('known-agree').checked = false; } });
$('known-test').addEventListener('click', () => startReading('test'));
$('known-skip').addEventListener('click', () => knownDo('skip'));
$('known-stop').addEventListener('click', () => stopReading());
sky.onEvent(({ type, data }) => { if (type === 'known') { known = data; renderKnown(); labelTips(); } });
sky.known('view').then((k) => { known = k; if (config) renderKnown(); });
