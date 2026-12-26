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
  if (id === 'chats') sky.memory().then(renderMemory);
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
function renderPrefs() {
  $('opt-speed').value = config.speed; $('opt-volume').value = config.volume;
  $('opt-mic-level').value = config.micLevel;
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
$('opt-mic').addEventListener('change', (e) => { stopMicTest(); change({ micId: e.target.value }); });
$('opt-mic-level').addEventListener('change', (e) => change({ micLevel: e.target.value }));
let micTest = null;
function stopMicTest() {
  if (!micTest) return;
  clearInterval(micTest.clock); micTest.stream.getTracks().forEach((x) => x.stop()); micTest.ctx.close();
  micTest = null; $('mic-meter').value = 0; $('mic-test').disabled = false;
}
const micResult = (key, kind = '') => { $('mic-result').textContent = key && t(key); $('mic-result').className = `result ${kind}`; };
$('mic-test').addEventListener('click', async () => {
  if (micTest) return;
  $('mic-test').disabled = true; micResult('micSpeak');
  try {
    const stream = await openMic(), ctx = new AudioContext(), meter = ctx.createAnalyser(), data = new Float32Array(1024);
    meter.fftSize = 1024; ctx.createMediaStreamSource(stream).connect(meter);
    const until = Date.now() + 5000; let best = 0;
    micTest = { stream, ctx, clock: setInterval(() => {
      meter.getFloatTimeDomainData(data);
      const level = Math.sqrt(data.reduce((s, v) => s + v * v, 0) / data.length);
      best = Math.max(best, level);
      $('mic-meter').value = Math.min(1, Math.sqrt(level) * 1.8); // escala parecida com a do ouvido
      if (Date.now() < until) return;
      stopMicTest();
      micResult(best > 0.02 ? 'micGood' : best > 0.004 ? 'micWeak' : 'micNone', best > 0.02 ? 'ok' : 'bad');
    }, 50) };
    loadMics();
  } catch { stopMicTest(); $('mic-test').disabled = false; micResult('e_mic', 'bad'); }
});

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
