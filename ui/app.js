'use strict';
const $ = (id) => document.getElementById(id);
const PROVIDERS = [['groq', 'Groq', 'console.groq.com'], ['openskydive', 'OpenSkydive AI', 'OpenSkydive'], ['claude', 'Claude', 'Anthropic'], ['claudecode', 'Claude Code', 'Anthropic'], ['gemini', 'Gemini', 'Google'], ['grok', 'Grok', 'xAI'], ['openai', 'ChatGPT', 'OpenAI']];
const nameOf = (id) => PROVIDERS.find((p) => p[0] === id)?.[1] || '';

let config, info, chosen, testing = false;
let first = true; // primeira vez: só o essencial, sem barra lateral
let waveColors = ['#8fd0ff', '#ff9147', '#2f4262'];
let state = 'waiting', micOn = false, loading = null, searching = false;

const t = (key, arg) => {
  const s = STRINGS[config.language === 'en' ? 'en' : 'pt'][key] ?? key;
  return s.replace('{0}', () => arg ?? '');
};
const PHRASES = { jarvis: 'Hey Jarvis', skydive: 'Hey Skydive', openskydive: 'Hey OpenSkydive' };
const wakePhrase = () => PHRASES[config.wakeWord] || config.wakeCustom || PHRASES.openskydive;

function translatePage() {
  document.documentElement.lang = config.language === 'en' ? 'en' : 'pt';
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = t(el.dataset.t);
  for (const el of document.querySelectorAll('[data-ph]')) el.placeholder = t(el.dataset.ph);
  for (const el of document.querySelectorAll('[data-p]')) { el.placeholder = t(el.dataset.p); el.setAttribute('aria-label', t(el.dataset.p)); }
}

/* ---------- configuração ---------- */
function renderSetup() {
  translatePage();
  document.querySelector(`[name=language][value=${config.language}]`).checked = true;
  $('language-hint').textContent = t(`hint_${config.language}`);
  $('providers').replaceChildren(...PROVIDERS.map(([id, name, by]) => {
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'provider', value: id, checked: id === chosen });
    const row = document.createElement('span');
    const side = document.createElement('small');
    side.textContent = config.ready[id] ? t('ready') : by;
    side.classList.toggle('ready', !!config.ready[id]);
    row.append(name, side);
    label.append(input, row);
    return label;
  }));
  renderSkydive();
  const cc = chosen === 'claudecode';
  $('key-label').textContent = cc ? t('keyOptional') : t('keyFor', chosen === 'openskydive' ? 'Groq' : nameOf(chosen));
  $('key-hint').textContent = config.hasKey[chosen] ? t('keySaved') : cc ? t(info.claudeCode ? 'ccHint' : 'ccMissing') : t('keyHint');
  $('key-page').textContent = t(cc ? 'installCc' : 'getKey');
  $('key-page').hidden = cc && info.claudeCode;
  $('forget').hidden = !config.hasKey[chosen];
  $('test').disabled = testing;
  $('test').textContent = t(testing ? 'testing' : 'test');
  $('continue').disabled = testing || preparing || !config.ready[chosen] || (chosen === 'openskydive' && chosenEngine() !== (config.skydive.engine === 'local' ? config.skydive.model : 'groq'));
  const models = config.modelLists[chosen] || [];
  $('opt-model').replaceChildren(...models.map((m) => new Option(m, m, false, m === config.models[chosen])));
  $('opt-model').disabled = !models.length || config.provider !== chosen || (chosen === 'openskydive' && chosenEngine() !== 'groq');
  $('continue').textContent = t(first ? 'continue' : 'backToTalk');
  $('setup-title').textContent = first ? 'OpenSkydive' : t('settings');
  $('setup').classList.toggle('first', first);
  $('opt-voice').value = config.voice;
  $('opt-hearing').value = config.hearing;
  $('opt-size').value = config.localSize;
  const wake = config.wakeMode === 'wake';
  document.querySelector(`[name=wakeMode][value=${config.wakeMode}]`).checked = true;
  document.querySelector(`[name=wakeWord][value=${config.wakeWord}]`).checked = true;
  $('wake-hint').textContent = wake ? t('wakeHint', wakePhrase()) : t('alwaysHint');
  $('wake-options').hidden = !wake;
  $('custom-row').hidden = config.wakeWord !== 'custom';
  if (document.activeElement !== $('wake-custom')) $('wake-custom').value = config.wakeCustom;
  $('opt-wake-level').value = config.wakeLevel;
  if (document.activeElement !== $('user-name')) $('user-name').value = config.userName;
  $('name-hint').textContent = t('userNameHint');
  renderLook();
  renderPrefs(); renderSide();
}

/* ---------- OpenSkydive AI ---------- */
let pc = null, engine = null, preparing = false;
const LOCAL = ['qwen3.5:2b', 'qwen3.5:0.8b'];
const gb = (n) => (n / 2 ** 30).toLocaleString(config.language === 'en' ? 'en-GB' : 'pt-PT', { maximumFractionDigits: 1, minimumFractionDigits: 1 }) + ' GB';
const secs = (n) => n.toLocaleString(config.language === 'en' ? 'en-GB' : 'pt-PT', { maximumFractionDigits: 1 });
const chosenEngine = () => engine || (config.skydive.engine === 'local' ? config.skydive.model : 'groq');
function renderSkydive() {
  const own = chosen === 'openskydive';
  const local = own && chosenEngine() !== 'groq';
  $('skydive').hidden = !own;
  $('key-form').hidden = local;
  if (!own) return;
  if (!pc) { $('pc-values').textContent = t('pcChecking'); $('pc-verdict').textContent = ''; $('engines').replaceChildren(); $('local-row').hidden = true; return; }
  const big = pc.models[LOCAL[0]];
  $('pc-values').textContent = t('pcValues').replace('{ram}', gb(pc.ram)).replace('{free}', gb(pc.free)).replace('{gpu}', pc.gpu || t('pcNoGpu')).replace('{disk}', gb(pc.disk));
  $('pc-verdict').textContent = big.ok ? t('pcGood') : `${t('pcWeak')} ${big.reasons.map((r) => t(`pc_${r}`).replace('{need}', gb(big.need)).replace('{reply}', big.speed ? secs(big.speed.reply) : '')).join(' ')}`;
  const focused = document.activeElement?.name === 'engine';
  $('engines').replaceChildren(...['groq', ...LOCAL].map((id) => {
    const label = document.createElement('label');
    const input = Object.assign(document.createElement('input'), { type: 'radio', name: 'engine', value: id, checked: id === chosenEngine(), disabled: preparing });
    const text = document.createElement('span');
    const small = document.createElement('small');
    const m = pc.models[id];
    text.append(id === 'groq' ? t('engineGroq') : t(id === LOCAL[0] ? (big.ok ? 'engineLocal' : 'engineAnyway') : 'engineSmall'), small);
    const best = big.ok ? id === LOCAL[0] : id === 'groq';
    small.textContent = [best ? t('recommended') : '', m ? (m.speed ? t('engineSpeed').replace('{reply}', secs(m.speed.reply)).replace('{load}', secs(m.speed.load)) : m.installed ? t('engineInstalled') : t('engineDownload', gb(m.download))) : t('engineGroqHint')].filter(Boolean).join(' · ');
    label.append(input, text);
    return label;
  }));
  if (focused) document.querySelector('[name=engine]:checked').focus();
  const m = pc.models[chosenEngine()];
  $('local-row').hidden = !local;
  if (local) {
    $('prepare').hidden = !pc.ollama && !m.installed;
    $('prepare').disabled = preparing;
    $('prepare').textContent = m.installed ? t(m.speed ? 'testAgain' : 'testLocal') : t('downloadTest', gb(m.download));
    $('ollama-page').hidden = pc.ollama;
    $('cancel-prepare').hidden = !preparing;
    if (!pc.ollama && !preparing) showLocal(t('e_noollama'), 'bad');
  }
  $('offline-row').hidden = local || !LOCAL.some((id) => config.skydive.tested[id]);
  $('opt-offline').checked = config.skydive.offline;
}
function showLocal(text, kind = '') { $('local-result').textContent = text; $('local-result').className = `result ${kind}`; }
async function openSkydive() {
  pc = await sky.pcCheck().catch(() => null);
  if (!pc) { $('pc-values').textContent = t('e_other'); return; }
  // PC à altura e ainda nada escolhido: sugere logo a IA local.
  if (!config.ready.openskydive && !config.hasKey.groq && pc.models[LOCAL[0]].ok && pc.ollama) engine = LOCAL[0];
  if (!$('setup').hidden) renderSetup();
}
$('engines').addEventListener('change', async (e) => {
  engine = e.target.value;
  showLocal(''); showResult('');
  const tested = !!config.skydive.tested[engine];
  if (engine === 'groq' || tested) await change({ skydive: engine === 'groq' ? { engine } : { engine: 'local', model: engine } });
  if (config.ready.openskydive && (engine === 'groq' || tested)) await change({ provider: 'openskydive' });
  renderSetup();
});
$('prepare').addEventListener('click', async () => {
  const model = chosenEngine();
  preparing = true; showLocal(t('local_starting')); renderSetup();
  const r = await sky.prepareLocal(model, true).catch((err) => ({ ok: false, code: 'other', detail: err.message }));
  preparing = false;
  if (r.ok) config = r.config;
  pc = await sky.pcCheck().catch(() => pc);
  if (r.ok) showLocal(t('localWorks', secs(config.skydive.tested[model].reply)), 'ok'); else showLocal(r.code === 'canceled' ? t('canceled') : errorText(r), r.code === 'canceled' ? '' : 'bad');
  renderSetup();
});
$('cancel-prepare').addEventListener('click', () => sky.cancelLocal());
$('ollama-page').addEventListener('click', () => sky.keyPage('ollama'));
$('opt-offline').addEventListener('change', (e) => change({ skydive: { offline: e.target.checked } }));
function renderMemory(facts) {
  $('memory-hint').textContent = t(facts.length ? 'memoryHint' : 'memoryEmpty');
  $('memory-clear').hidden = !facts.length;
  $('memory').replaceChildren(...facts.map((f) => {
    const li = document.createElement('li');
    const b = Object.assign(document.createElement('button'), { type: 'button', className: 'link', textContent: t('memoryDelete') });
    b.setAttribute('aria-label', `${t('memoryDelete')}: ${f}`); b.dataset.tip = 'tip_memoryDelete';
    b.addEventListener('click', async () => renderMemory(await sky.memory('remove', f)));
    li.append(f, b);
    return li;
  }));
}
$('memory-clear').addEventListener('click', async () => renderMemory(await sky.memory('clear')));

/* ---------- aparência ---------- */
let backgroundUrl = null;
function paint(look = config.appearance) {
  const p = palette(look);
  const root = document.documentElement;
  for (const [k, v] of Object.entries(p)) root.style.setProperty(k, v);
  root.style.colorScheme = contrast('#ffffff', look.background) > contrast('#0d1117', look.background) ? 'dark' : 'light';
  const veil = look.background + Math.round(look.dim * 2.55).toString(16).padStart(2, '0');
  document.body.style.backgroundImage = look.image && backgroundUrl ? `linear-gradient(${veil}, ${veil}), url("${backgroundUrl}")` : 'none';
  waveColors = [p['--wave'], p['--mark'], p['--line']];
}
function renderLook() {
  const look = config.appearance;
  paint(look);
  $('themes').replaceChildren(...Object.entries(THEMES).map(([id, c]) => {
    const b = document.createElement('button');
    b.type = 'button'; b.dataset.tip = 'tip_theme';
    b.style.background = c.background;
    b.style.color = palette(c)['--text'];
    b.setAttribute('aria-pressed', ['main', 'wave', 'background'].every((k) => c[k] === look[k]));
    for (const k of ['main', 'wave']) { const dot = document.createElement('i'); dot.style.background = c[k]; b.append(dot); }
    const name = document.createElement('b'); name.textContent = t(`theme_${id}`); b.append(name);
    b.addEventListener('click', async () => { await change({ appearance: c }); $('themes').children[Object.keys(THEMES).indexOf(id)].focus(); });
    return b;
  }));
  for (const k of ['main', 'wave', 'background']) $(`color-${k}`).value = look[k];
  $('opt-text-size').value = look.size;
  $('opt-dim').value = look.dim;
  $('dim-row').hidden = $('remove-image').hidden = !look.image;
  $('opt-overlay').checked = config.overlay;
  $('opt-screen-image').checked = config.screenImage;
}
for (const k of ['main', 'wave', 'background']) {
  $(`color-${k}`).addEventListener('input', (e) => paint({ ...config.appearance, [k]: e.target.value })); // pré-visualiza logo
  $(`color-${k}`).addEventListener('change', (e) => change({ appearance: { [k]: e.target.value } }));
}
$('opt-dim').addEventListener('input', (e) => paint({ ...config.appearance, dim: Number(e.target.value) }));
$('opt-dim').addEventListener('change', (e) => change({ appearance: { dim: Number(e.target.value) } }));
$('opt-text-size').addEventListener('change', (e) => change({ appearance: { size: e.target.value } }));
$('opt-screen-image').addEventListener('change', (e) => change({ screenImage: e.target.checked }));
$('opt-overlay').addEventListener('change', (e) => change({ overlay: e.target.checked }));
$('pick-image').addEventListener('click', async () => {
  $('look-error').textContent = '';
  const r = await sky.pickBackground();
  if (r.error) $('look-error').textContent = t('imageBad');
  if (r.config) { config = r.config; backgroundUrl = r.url; renderSetup(); }
});
$('remove-image').addEventListener('click', async () => { config = await sky.removeBackground(); backgroundUrl = null; renderSetup(); });
$('reset-look').addEventListener('click', async () => { config = await sky.resetAppearance(); backgroundUrl = null; renderSetup(); });

$('user-name').addEventListener('change', async (e) => {
  const next = await sky.userName(e.target.value.trim());
  if (!next) { $('name-hint').textContent = t('userNameBad'); return; }
  config = next;
  e.target.value = config.userName;
  $('name-hint').textContent = t('userNameHint');
});

/* ---------- arranque com o Windows ---------- */
async function renderStartup(wanted) {
  const on = await sky.startup(wanted).catch(() => false);
  $('opt-startup').checked = on === true;
  $('opt-startup').disabled = on === null;
  $('startup-hint').textContent = t(on === null ? 'startupDev' : wanted !== undefined && on !== wanted ? 'startupFail' : 'startupHint');
}
$('opt-startup').addEventListener('change', (e) => renderStartup(e.target.checked));
addEventListener('focus', () => { if (!$('setup').hidden) renderStartup(); });

/* ---------- reconhecimento ---------- */
$('wake-modes').addEventListener('change', (e) => change({ wakeMode: e.target.value }));
$('wake-words').addEventListener('change', async (e) => {
  $('wake-error').textContent = '';
  await change({ wakeWord: e.target.value });
  if (config.wakeWord === 'custom') $('wake-custom').focus();
});
$('wake-custom').addEventListener('change', async (e) => {
  const letters = e.target.value.normalize('NFD').replace(/[^a-z0-9]/gi, '').length;
  $('wake-error').textContent = letters < 5 ? t('wakeShort') : '';
  if (letters >= 5) await change({ wakeCustom: e.target.value });
});

function showResult(text, kind = '') { $('result').textContent = text; $('result').className = `result ${kind}`; }
const span = (s) => (s < 90 ? t('seconds', Math.ceil(s)) : s < 5400 ? t('minutes', Math.ceil(s / 60)) : t('hours', Math.ceil(s / 3600)));
const errorText = ({ code, detail, wait }) => {
  if (code === 'wrongservice') return t('e_wrongservice', nameOf(detail));
  if (code === 'ratelimit' && wait) return `${t('e_ratelimit')} ${t('waitFor', span(wait))}`;
  const known = STRINGS.pt[`e_${code}`] ? code : 'other';
  return t(`e_${known}`) + (known === 'other' && detail ? ` ${detail}` : '');
};
async function change(patch) { config = await sky.settings(patch); renderSetup(); }

$('languages').addEventListener('change', async (e) => { showResult(''); await change({ language: e.target.value }); renderStartup(); });
$('providers').addEventListener('change', async (e) => {
  chosen = e.target.value;
  engine = null; showLocal('');
  if (chosen === 'openskydive') openSkydive();
  $('key').value = '';
  showResult('');
  await change(config.ready[chosen] ? { provider: chosen } : {});
  document.querySelector(`[name=provider][value=${chosen}]`).focus();
});
$('key-form').addEventListener('submit', async (e) => {
  e.preventDefault();
  if (testing) return;
  const provider = chosen;
  testing = true; showResult(''); renderSetup();
  const r = await sky.testKey(provider, $('key').value).catch((err) => ({ ok: false, code: 'other', detail: err.message }));
  testing = false;
  if (r.ok) { config = r.config; chosen = provider; $('key').value = ''; showResult(t('works'), 'ok'); } else showResult(errorText(r), 'bad');
  renderSetup();
  if (r.ok) $('continue').focus();
});
$('key').addEventListener('input', () => showResult(''));
$('key-page').addEventListener('click', () => sky.keyPage(chosen));
$('forget').addEventListener('click', async () => { config = await sky.forgetKey(chosen); showResult(''); renderSetup(); });
for (const [id, key] of [['opt-model', 'model'], ['opt-voice', 'voice'], ['opt-hearing', 'hearing'], ['opt-size', 'localSize'], ['opt-wake-level', 'wakeLevel']]) {
  $(id).addEventListener('change', (e) => change({ [key]: e.target.value }));
}
$('continue').addEventListener('click', async () => {
  if (config.wakeMode === 'wake' && config.wakeWord === 'custom' && !config.wakeCustom) { if (!first) openTab('wake'); $('wake-error').textContent = t('wakeShort'); $('wake-custom').focus(); return; }
  if (config.provider !== chosen) config = await sky.settings({ provider: chosen });
  openTalk();
});

/* ---------- conversa ---------- */
function welcome() {
  const h = new Date().getHours(), en = config.language === 'en';
  if (config.userName) addLine('assistant greet', t(h >= 5 && h < 12 ? 'greetMorning' : h >= 12 && h < (en ? 18 : 20) ? 'greetAfternoon' : 'greetEvening', config.userName));
  addLine('note', t('empty'));
}
async function openTalk() {
  if (!config.provider || !config.ready[config.provider]) return openSetup();
  const already = !$('talk').hidden;
  stopMicTest(); hideTip();
  $('setup').hidden = $('plugins').hidden = true; $('talk').hidden = false; $('side').hidden = false;
  $('open-plugins').removeAttribute('aria-current');
  if (first) { first = false; openTab('general'); fitSide(); loadChats(); }
  sky.talking(true);
  translatePage(); renderSide();
  if (already) return;
  if (!$('log').childElementCount) welcome();
  loading = t('loading'); render();
  await setMic(true);
  await sky.warmUp();
  loading = null; render();
}
function leaveTalk() {
  if ($('talk').hidden) return;
  sky.stop(); setMic(false); sky.talking(false);
  $('talk').hidden = true;
}
function openSetup() {
  leaveTalk();
  chosen = config.provider;
  engine = null; showLocal('');
  if (chosen === 'openskydive') openSkydive();
  $('plugins').hidden = true; $('setup').hidden = false;
  $('open-plugins').removeAttribute('aria-current');
  tuck(); showResult(''); renderSetup(); renderStartup();
  const tab = TABS.find((b) => b.getAttribute('aria-selected') === 'true'); if (tab) openTab(tab.dataset.tab);
}
$('open-setup').addEventListener('click', openSetup);
$('type-form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (!$('type').value.trim()) return;
  audioContext().resume();
  sky.text($('type').value);
  $('type').value = '';
});

let reply = null;
function addLine(kind, text) {
  const p = document.createElement('p');
  p.className = kind; p.textContent = text;
  $('log').append(p);
  while ($('log').childElementCount > 300) $('log').firstChild.remove();
  scrollLog();
  return p;
}
const scrollLog = () => { $('log').scrollTop = $('log').scrollHeight; };

function render() {
  const busy = ['transcribing', 'thinking', 'speaking'].includes(state);
  const shown = busy ? state : loading ? 'loading' : !micOn ? 'muted' : state;
  $('status').textContent = t(`s_${shown}`);
  $('substatus').textContent = shown === 'loading' ? loading : searching && state === 'thinking' ? t('searching') : STRINGS.pt[`d_${shown}`] ? t(`d_${shown}`, wakePhrase()).replace('{1}', shortcutText()) : '';
  $('mic').setAttribute('aria-pressed', micOn);
  $('mic').setAttribute('aria-label', t(micOn ? 'micOff' : 'micOn'));
  $('mic').dataset.tip = micOn ? 'micOff' : 'micOn';
}

sky.onEvent(({ type, data }) => {
  if (type === 'state') { state = data; if (data !== 'thinking') searching = false; render(); }
  else if (type === 'user') { reply = null; addLine('user', data); }
  else if (type === 'delta') {
    if (!reply && !data.trim()) return;
    reply ||= addLine('assistant', '');
    reply.textContent = (reply.textContent + data).replace(/\*\*/g, '').replace(/\s*\(?\[[^\]]*\]\(https?:[^)]*\)\)?/g, '');
    scrollLog();
  } else if (type === 'reply-end') reply = null;
  else if (type === 'searching') { searching = true; render(); }
  else if (type === 'action') addLine('note', t(`a_${data.name}`, data.label));
  else if (type === 'wake') chime();
  else if (type === 'audio') player.add(data);
  else if (type === 'audio-end') player.end();
  else if (type === 'audio-stop') player.stop();
  else if (type === 'error') addLine('bad', errorText(data));
  else if (type === 'notice') addLine('note', t(`n_${data.code}`));
  else if (type === 'download') { if (loading) { loading = data < 100 ? t('download', data) : t('loading'); render(); } }
  else if (type === 'loading-ai') { loading = t('loadingAi'); render(); }
  else if (type === 'local-progress') showLocal(t(`local_${data.step}`, data.pct));
  else if (type === 'config') { config = data; if ($('setup').hidden) render(); else renderSetup(); }
  else if (type === 'talk-key') { // atalho: ouvir já; se já estava a ouvir, desliga
    if ($('talk').hidden) return;
    if (!micOn) setMic(true).then(() => sky.wake()); else if (state === 'waiting') sky.wake(); else setMic(false);
  } else if (type === 'alarm') chime(3);
  else if (type === 'announce') { reply = null; addLine('note', data); }
});

/* ---------- som ---------- */
let out, outMeter, outVolume;
function audioContext() {
  if (!out) {
    out = new AudioContext();
    outMeter = out.createAnalyser(); outMeter.fftSize = 512;
    outVolume = out.createGain(); setVolume(config.volume);
    outMeter.connect(outVolume).connect(out.destination);
  }
  return out;
}

function setVolume(v) { if (outVolume) outVolume.gain.value = (v / 100) ** 1.6; }
// Dois toques curtos: "estou a ouvir-te". Um temporizador repete-os.
function chime(times = 1) {
  const ctx = audioContext();
  ctx.resume();
  for (let i = 0; i < times; i++) [[660, i * 0.5], [990, i * 0.5 + 0.09]].forEach(([freq, at]) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), when = ctx.currentTime + at;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(times > 1 ? 0.2 : 0.08, when + 0.01); g.gain.exponentialRampToValueAtTime(0.001, when + 0.16);
    o.connect(g).connect(ctx.destination); o.start(when); o.stop(when + 0.18);
  });
}

// Toca as frases seguidas, por ordem de chegada.
const player = {
  gen: 0, chain: Promise.resolve(), source: null,
  add({ bytes, rate = 1 }) {
    const gen = this.gen;
    this.chain = this.chain.then(async () => {
      if (gen !== this.gen) return;
      const ctx = audioContext();
      await ctx.resume();
      const copy = new Uint8Array(bytes);
      if (rate !== 1) return this.stretch(copy, rate);
      const buffer = await ctx.decodeAudioData(copy.buffer);
      if (gen !== this.gen) return;
      await new Promise((done) => {
        const s = ctx.createBufferSource();
        s.buffer = buffer; s.connect(outMeter); s.onended = done; s.start();
        this.source = s;
      });
    }).catch((e) => addLine('bad', errorText({ code: 'other', detail: e.message })));
  },
  // Vozes da internet: muda a velocidade sem mudar o tom.
  async stretch(copy, rate) {
    const url = URL.createObjectURL(new Blob([copy])), el = new Audio(url);
    const node = audioContext().createMediaElementSource(el);
    node.connect(outMeter);
    el.playbackRate = rate; el.preservesPitch = true;
    try { await new Promise((done, fail) => { this.source = { stop() { el.pause(); done(); } }; el.onended = done; el.onerror = () => fail(new Error('audio')); el.play().catch(fail); }); }
    finally { node.disconnect(); URL.revokeObjectURL(url); }
  },
  end() { const gen = this.gen; this.chain = this.chain.then(() => { if (gen === this.gen) sky.playbackDone(); }); },
  stop() { this.gen++; try { this.source?.stop(); } catch {} this.source = null; },
};

let mic = null, micMeter = null, micQueue = Promise.resolve();
function setMic(on) {
  micQueue = micQueue.then(() => switchMic(on));
  return micQueue;
}
// Se o microfone escolhido não estiver ligado, usa o do Windows.
const openMic = () => navigator.mediaDevices.getUserMedia({ audio: { ...(config.micId ? { deviceId: { ideal: config.micId } } : {}), echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } });
async function switchMic(on) {
  if (on && !mic) {
    try {
      const stream = await openMic();
      const ctx = new AudioContext({ sampleRate: 16000 });
      mic = { stream, ctx };
      await ctx.audioWorklet.addModule('mic-worklet.js');
      const src = ctx.createMediaStreamSource(stream);
      micMeter = ctx.createAnalyser(); micMeter.fftSize = 512;
      const framer = new AudioWorkletNode(ctx, 'framer', { numberOfOutputs: 0 });
      framer.port.onmessage = (e) => { if (micOn) sky.frame(e.data); };
      src.connect(micMeter); src.connect(framer);
      stream.getTracks()[0].onended = () => { setMic(false); addLine('bad', t('e_mic')); };
    } catch (e) { console.error(e); closeMic(); addLine('bad', t('e_mic')); on = false; }
  } else if (!on) closeMic();
  micOn = on;
  sky.mic(on);
  render();
}
function closeMic() {
  mic?.stream.getTracks().forEach((tr) => { tr.onended = null; tr.stop(); });
  mic?.ctx.close();
  mic = micMeter = null;
}
$('mic').addEventListener('click', () => { audioContext().resume(); setMic(!micOn); });

/* ---------- mostrador: a tua voz entra para dentro, a do assistente sai para fora ---------- */
const TICKS = 96;
const levels = new Float32Array(TICKS);
const bins = new Uint8Array(256);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

function draw(now) {
  requestAnimationFrame(draw);
  if ($('talk').hidden) return;
  const canvas = $('dial');
  const size = Math.round(canvas.clientWidth * devicePixelRatio);
  if (canvas.width !== size) canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, size, size);
  g.translate(size / 2, size / 2);
  const speaking = state === 'speaking';
  const meter = speaking ? outMeter : micMeter;
  bins.fill(0);
  meter?.getByteFrequencyData(bins);
  const waiting = state === 'thinking' || state === 'transcribing';
  const r = size * 0.36, unit = size / 340;
  for (let i = 0; i < TICKS; i++) {
    const mirrored = i < TICKS / 2 ? i : TICKS - 1 - i;
    let v = bins[2 + Math.floor(mirrored * (speaking ? 1 : 1.6))] / 255;
    if (waiting) v = calm.matches ? 0.25 : Math.max(0, Math.cos((i / TICKS) * Math.PI * 2 - now / 260)) ** 8 * 0.6;
    levels[i] += (v - levels[i]) * (v > levels[i] ? 0.5 : 0.15);
    const major = i % 8 === 0;
    const len = (major ? 10 : 5) * unit + levels[i] * 34 * unit;
    g.save();
    g.rotate((i / TICKS) * Math.PI * 2 + Math.PI);
    g.beginPath();
    g.lineWidth = (major ? 3 : 2) * unit;
    g.lineCap = 'round';
    g.strokeStyle = levels[i] > 0.08 ? waveColors[speaking || waiting ? 0 : 1] : waveColors[2];
    if (speaking) { g.moveTo(0, r); g.lineTo(0, r + len); } else { g.moveTo(0, r + 24 * unit); g.lineTo(0, r + 24 * unit - len); }
    g.stroke();
    g.restore();
  }
  g.setTransform(1, 0, 0, 1, 0, 0);
}

// Só depois de todos os ficheiros da página estarem lidos.
addEventListener('DOMContentLoaded', async () => {
  info = await sky.init();
  config = info.config;
  chosen = config.provider || 'groq';
  if (config.appearance.image) backgroundUrl = await sky.background();
  paint();
  requestAnimationFrame(draw);
  if (config.provider && config.ready[config.provider]) openTalk();
  else { $('setup').hidden = false; renderSetup(); renderStartup(); if (chosen === 'openskydive') openSkydive(); }
});
