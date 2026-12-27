'use strict';
/* ---------- separadores das Definições ---------- */
const TABS = [...document.querySelectorAll('#tabs button')];
function openTab(id) {
  for (const b of TABS) {
    const on = b.dataset.tab === id;
    b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
    $(`pane-${b.dataset.tab}`).classList.toggle('open', on);
  }
  if (id !== 'voice') stopMicTest();
  $('setup').scrollTop = 0;
  if (id === 'voice') { loadVoices(); loadMics(); }
  if (id === 'wake') loadCallApps();
  if (id === 'chats') sky.memory().then(renderMemory);
  if (id === 'account') renderAccount(true); else forgetTyped();
}
$('tabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) openTab(b.dataset.tab); });
$('tabs').addEventListener('keydown', (e) => {
  const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key], i = TABS.indexOf(document.activeElement);
  if (!step || i < 0) return;
  const b = TABS[(i + step + TABS.length) % TABS.length];
  openTab(b.dataset.tab); b.focus(); e.preventDefault();
});

/* ---------- voz ---------- */
let voiceData = null;
async function loadVoices() { voiceData = await sky.voices().catch(() => null); renderVoices(); }
function renderVoices() {
  $('speed-value').textContent = `${secs(Number($('opt-speed').value))}×`;
  $('volume-value').textContent = `${$('opt-volume').value}%`;
  if (!voiceData) return;
  for (const l of ['pt', 'en']) $(`opt-voice-${l}`).replaceChildren(new Option(t('voiceDefault'), ''), ...voiceData.windows.filter((v) => v.lang.startsWith(l)).map((v) => new Option(`${v.name.replace(/^Microsoft /, '')} (${v.lang})`, v.id, false, v.id === config.voiceNames[l])));
  const cloud = config.voice === 'auto' ? voiceData.cloud : [];
  $('cloud-voice-row').hidden = !cloud.length;
  $('opt-cloud-voice').replaceChildren(...cloud.map((v) => new Option(v[0].toUpperCase() + v.slice(1), v, false, v === config.cloudVoices[config.provider])));
}
/* ---------- silêncio durante chamadas ---------- */
const CALL_APPS = { whatsapp: 'WhatsApp', discord: 'Discord', teams: 'Teams', telegram: 'Telegram', signal: 'Signal', slack: 'Slack', zoom: 'Zoom', phone: '', browser: '' };
let candidates = [];
async function loadCallApps() { candidates = await sky.callCandidates().catch(() => []); renderCalls(); }
function renderCalls() {
  $('opt-call-quiet').checked = config.callQuiet;
  $('call-options').hidden = !config.callQuiet;
  const row = (id, name, on, save) => {
    const label = document.createElement('label'), box = document.createElement('input');
    box.type = 'checkbox'; box.checked = on; box.dataset.app = id;
    box.addEventListener('change', async () => { await save(box.checked); document.querySelector(`#call-apps [data-app="${CSS.escape(id)}"]`)?.focus(); });
    label.append(box, ` ${name}`); return label;
  };
  $('call-apps').replaceChildren(...Object.entries(CALL_APPS).map(([id, name]) => row(id, name || t(`app_${id}`), config.callApps[id], (on) => change({ callApps: { [id]: on } }))),
    ...config.callExtra.map((id) => row(id, id, true, () => change({ callExtra: config.callExtra.filter((x) => x !== id) }))));
  const free = candidates.filter((n) => !config.callExtra.includes(n));
  $('call-add').replaceChildren(new Option(t(free.length ? 'callAdd' : 'callNone'), ''), ...free.map((n) => new Option(n, n)));
}
$('opt-call-quiet').addEventListener('change', (e) => change({ callQuiet: e.target.checked }));
$('call-add-button').addEventListener('click', () => { if ($('call-add').value) change({ callExtra: [...config.callExtra, $('call-add').value] }); });

// Diz quando uma opção não faz nada com a IA escolhida, em vez de a deixar parecer que faz.
function renderLimits() {
  const p = config.provider, local = p === 'openskydive' && config.skydive.engine === 'local', name = local ? t('by_local') : nameOf(p);
  const say = (id, show, key) => { $(id).textContent = show && p ? t(key, name) : ''; $(id).hidden = !$(id).textContent; };
  say('voice-hint', config.voice === 'auto' && !info.can.speak.includes(p), 'voiceNone');
  say('hearing-hint', config.hearing === 'auto' && (local || !info.can.hear.includes(p === 'openskydive' ? 'groq' : p)), 'hearingNone');
  say('see-hint', config.screenImage && (local || !info.can.see.includes(p)), 'seeNone');
}
function renderPrefs() {
  renderCalls(); renderLimits();
  $('opt-speed').value = config.speed; $('opt-volume').value = config.volume;
  $('opt-mic-level').value = config.micLevel; renderNoise();
  $('opt-save-chats').checked = config.saveChats;
  if (!catching) $('shortcut-now').textContent = shortcutText();
  renderVoices(); renderPermissions(); labelTips();
}
$('opt-speed').addEventListener('input', renderVoices);
$('opt-volume').addEventListener('input', () => { renderVoices(); setVolume(Number($('opt-volume').value)); });
$('opt-speed').addEventListener('change', (e) => change({ speed: Number(e.target.value) }));
$('opt-volume').addEventListener('change', (e) => change({ volume: Number(e.target.value) }));
$('opt-cloud-voice').addEventListener('change', (e) => change({ cloudVoice: e.target.value }));
for (const l of ['pt', 'en']) {
  $(`opt-voice-${l}`).addEventListener('change', (e) => change({ voiceNames: { [l]: e.target.value } }));
  $(`try-${l}`).addEventListener('click', async (e) => {
    e.preventDefault(); // está dentro do rótulo da lista
    $('voice-error').textContent = '';
    const audio = await sky.tryVoice(l).catch(() => null);
    if (!audio) { $('voice-error').textContent = t('e_novoice'); return; }
    player.stop(); player.add(audio);
  });
}

/* ---------- microfone ---------- */
async function loadMics() {
  const list = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter((d) => d.kind === 'audioinput' && !['default', 'communications'].includes(d.deviceId));
  $('opt-mic').replaceChildren(new Option(t('micDefault'), ''), ...list.map((d, i) => new Option(d.label || `${t('microphone')} ${i + 1}`, d.deviceId, false, d.deviceId === config.micId)));
}
navigator.mediaDevices.addEventListener('devicechange', loadMics);
$('opt-mic').addEventListener('change', (e) => { stopMicTest(); change({ micId: e.target.value }).then(renderNoise); });
$('opt-mic-level').addEventListener('change', (e) => change({ micLevel: e.target.value }));
$('opt-noise').addEventListener('change', async (e) => { stopMicTest(); await change({ noise: e.target.value }); renderNoise(); });
function renderNoise() {
  $('opt-noise').value = config.noise;
  $('noise-hint').textContent = t(config.noise === 'off' ? 'noiseOffHint' : config.noise === 'normal' ? 'noiseNormalHint' : myVoice() ? 'noiseStrongHint' : 'noiseLearnHint');
}
/* Teste: 5 segundos, com o som antes e depois do tratamento. Fica só na memória desta página e apaga-se ao sair ou passado um minuto. */
let micTest = null, takes = null, takeClock = null, playing = null;
function dropTakes() { clearTimeout(takeClock); try { playing?.stop(); } catch {} takes = playing = null; $('mic-replay').hidden = true; }
function endMicTest() {
  if (!micTest) return;
  clearInterval(micTest.clock); micTest.streams.forEach((s) => s.getTracks().forEach((x) => x.stop())); micTest.ctx.close();
  micTest = null; $('mic-meter').value = 0; $('mic-test').disabled = false;
}
function stopMicTest() { endMicTest(); dropTakes(); stopReading(); }
const micResult = (key, kind = '') => { $('mic-result').textContent = key && t(key); $('mic-result').className = `result ${kind}`; };
$('mic-test').addEventListener('click', async () => {
  if (micTest) return;
  dropTakes(); $('mic-test').disabled = true; micResult('micSpeak');
  const strong = config.noise === 'strong', mine = micTest = { streams: [], ctx: new AudioContext({ sampleRate: 16000 }), clock: 0 };
  try {
    const { ctx } = mine; await ctx.audioWorklet.addModule('mic-worklet.js');
    const take = async (ask) => {
      const stream = await ask; if (micTest !== mine) { stream.getTracks().forEach((x) => x.stop()); throw new Error('stop'); }
      mine.streams.push(stream); const parts = [], node = new AudioWorkletNode(ctx, 'framer', { numberOfOutputs: 0 });
      node.port.onmessage = (e) => { if (parts.length < 160) parts.push(e.data); }; ctx.createMediaStreamSource(stream).connect(node); return parts;
    };
    const after = await take(openMic(strong)); // no Forte mede-se o volume verdadeiro, sem o Windows o ir mudando
    const before = config.noise === 'off' ? null : await take(micAsk({ echoCancellation: false, noiseSuppression: false, autoGainControl: !strong })).catch(() => null);
    if (micTest !== mine) return;
    const until = Date.now() + 5000, level = (f) => (f ? Math.sqrt(f.reduce((s, v) => s + v * v, 0) / f.length) : 0);
    let best = 0, seenParts = 0;
    mine.clock = setInterval(async () => {
      for (; seenParts < after.length; seenParts++) best = Math.max(best, level(after[seenParts]));
      $('mic-meter').value = Math.min(1, Math.sqrt(level(after.at(-1))) * 1.8); // escala parecida com a do ouvido
      if (Date.now() < until) return;
      const join = (l) => { const o = new Float32Array(l.length * 512); l.forEach((f, i) => o.set(f, i * 512)); return o; };
      endMicTest(); loadMics();
      takes = { after: join(after), before: before?.length ? join(before) : null }; takeClock = setTimeout(dropTakes, 60_000);
      $('mic-replay').hidden = false; $('mic-before').hidden = !takes.before;
      if (strong) {
        micResult('micLearning'); const r = await sky.learnMic(takes.after); config = r.config; renderNoise();
        return micResult(r.ok ? 'micLearned' : 'micNotLearned', r.ok ? 'ok' : 'bad');
      }
      micResult(best > 0.02 ? 'micGood' : best > 0.004 ? 'micWeak' : 'micNone', best > 0.02 ? 'ok' : 'bad');
    }, 50);
    loadMics();
  } catch { if (micTest === mine) { stopMicTest(); micResult('e_mic', 'bad'); } }
});
// As duas com o mesmo volume, para a comparação ser justa.
function replay(which) {
  if (!takes?.[which]) return;
  try { playing?.stop(); } catch {}
  const ctx = audioContext(), pcm = takes[which], b = ctx.createBuffer(1, pcm.length, 16000), g = ctx.createGain(); b.copyToChannel(pcm, 0);
  let top = 0; for (const v of takes.after) top = Math.max(top, Math.abs(v)); g.gain.value = Math.min(12, 0.7 / Math.max(top, 0.01));
  playing = ctx.createBufferSource(); playing.buffer = b; playing.connect(g).connect(ctx.destination); playing.start();
}
$('mic-before').addEventListener('click', () => replay('before'));
$('mic-after').addEventListener('click', () => replay('after'));

/* ---------- atalho ---------- */
let catching = false;
const shortcutText = () => config.shortcut.split('+').map((k) => STRINGS.pt[`key_${k}`] ? t(`key_${k}`) : k).join(' + ');
const shortcutResult = (key, kind = '') => { $('shortcut-result').textContent = key && t(key); $('shortcut-result').className = `result ${kind}`; };
$('shortcut-set').addEventListener('click', () => { catching = true; $('shortcut-now').textContent = t('shortcutPress'); shortcutResult(''); });
const endCatch = () => { catching = false; $('shortcut-now').textContent = shortcutText(); };
$('shortcut-set').addEventListener('blur', () => { if (catching) endCatch(); });
$('shortcut-set').addEventListener('keydown', async (e) => {
  if (!catching || e.key === 'Tab') return;
  e.preventDefault(); e.stopPropagation();
  if (e.key === 'Escape') return endCatch();
  if (['Control', 'Alt', 'Shift', 'Meta', 'AltGraph'].includes(e.key)) return;
  const key = /^Key[A-Z]$/.test(e.code) ? e.code[3] : /^Digit\d$/.test(e.code) ? e.code[5] : /^F\d+$/.test(e.code) || e.code === 'Space' ? e.code : '?';
  const r = await sky.shortcut([e.ctrlKey && 'Control', e.altKey && 'Alt', e.shiftKey && 'Shift', key].filter(Boolean).join('+'));
  if (r.ok) config = r.config;
  endCatch();
  shortcutResult(r.ok ? 'shortcutOk' : `e_${r.code}`, r.ok ? 'ok' : 'bad');
});

/* ---------- permissões ---------- */
function renderPermissions() {
  if ($('permissions').contains(document.activeElement)) return; // não perder o foco do teclado
  $('permissions').replaceChildren(...info.groups.map((g) => {
    const row = Object.assign(document.createElement('div'), { className: 'option' });
    row.setAttribute('role', 'radiogroup'); row.setAttribute('aria-label', t(`p_${g}`));
    const text = document.createElement('span'); text.textContent = t(`p_${g}`);
    const box = Object.assign(document.createElement('div'), { className: 'level' });
    box.append(...['auto', 'ask', 'never'].map((l) => {
      const label = document.createElement('label');
      const input = Object.assign(document.createElement('input'), { type: 'radio', name: `perm-${g}`, value: l, checked: config.permissions[g] === l });
      const s = document.createElement('span'); s.textContent = t(`l_${l}`);
      input.addEventListener('change', () => change({ permissions: { [g]: l } }));
      label.append(input, s);
      return label;
    }));
    row.append(text, box);
    return row;
  }));
}

/* ---------- conversas e memória ---------- */
const chatsResult = (text, kind = '') => { $('chats-result').textContent = text; $('chats-result').className = `result ${kind}`; };
$('opt-save-chats').addEventListener('change', (e) => change({ saveChats: e.target.checked }));
$('chats-export').addEventListener('click', async () => {
  chatsResult('');
  const r = await sky.exportChats();
  if (!r.canceled) chatsResult(r.ok ? t('chatsExported', r.file) : t('e_export'), r.ok ? 'ok' : 'bad');
});
$('chats-clear').addEventListener('click', async () => { chatsResult(''); if (await sky.clearChats()) { clearLog(); await loadChats(); chatsResult(t('chatsCleared'), 'ok'); } });
$('memory-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (!$('memory-new').value.trim()) return;
  const facts = await sky.memory('add', $('memory-new').value);
  $('memory-error').textContent = facts ? '' : t('e_memory');
  if (facts) { $('memory-new').value = ''; renderMemory(facts); }
});
