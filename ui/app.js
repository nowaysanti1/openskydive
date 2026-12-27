'use strict';
const $ = (id) => document.getElementById(id);
const PROVIDERS = [['groq', 'Groq', 'console.groq.com'], ['openskydive', 'OpenSkydive AI', 'OpenSkydive'], ['claude', 'Claude', 'Anthropic'], ['claudecode', 'Claude Code', 'Anthropic'], ['gemini', 'Gemini', 'Google'], ['grok', 'Grok', 'xAI'], ['openai', 'ChatGPT', 'OpenAI']];
const nameOf = (id) => PROVIDERS.find((p) => p[0] === id)?.[1] || '';
const whoAnswered = (by) => (['local', 'commands'].includes(by) ? t(`by_${by}`) : nameOf(by));

let config, info, chosen, testing = false, seen = true;
let first = true; // primeira vez: só o essencial, sem barra lateral
let waveColors = ['#8fd0ff', '#ff9147', '#2f4262'];
let holding = false, held = false; // holding: a guardar som do botão; held: já é mesmo segurar
let translator = { on: false }; // modo tradutor
let game = null, gameTalk = false; // Modo Gaming; gameTalk: o microfone aberto só para este pedido
let state = 'waiting', micOn = false, loading = null, searching = false;

const t = (key, ...args) => {
  const s = STRINGS[config.language === 'en' ? 'en' : 'pt'][key] ?? key;
  return s.replace(/\{(\d)\}/g, (m, i) => args[i] ?? (i === '0' ? '' : m));
};
const PHRASES = { jarvis: 'Hey Jarvis', skydive: 'Hey Skydive', openskydive: 'Hey OpenSkydive' };
const wakePhrase = () => PHRASES[config.wakeWord] || config.wakeCustom || PHRASES.openskydive;

const greetLine = () => {
  const h = new Date().getHours(), en = config.language === 'en';
  return t(h >= 5 && h < 12 ? 'greetMorning' : h >= 12 && h < (en ? 18 : 20) ? 'greetAfternoon' : 'greetEvening', config.userName);
};
// O nome mudou, nas Definições ou por voz: atualiza logo tudo o que o mostra.
function showName() {
  renderSide();
  const line = document.querySelector('#log .greet');
  if (line && config.userName) line.textContent = greetLine(); else line?.remove();
  if (document.activeElement !== $('user-say')) $('user-say').value = config.userSay;
  $('say-row').hidden = !config.userName;
}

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
  renderSkydive(); renderFallback();
  const cc = chosen === 'claudecode';
  $('key-label').textContent = cc ? t('keyOptional') : t('keyFor', chosen === 'openskydive' ? 'Groq' : nameOf(chosen));
  $('key-hint').textContent = config.hasKey[chosen] ? t('keySaved') : cc ? t(info.claudeCode ? 'ccHint' : 'ccMissing') : t('keyHint');
  $('key-page').textContent = t(cc ? 'installCc' : 'getKey');
  $('key-page').hidden = cc && info.claudeCode;
  $('forget').hidden = !config.hasKey[chosen];
  $('test').disabled = testing;
  $('test').textContent = t(testing ? 'testing' : 'test');
  // Nas Definições dá sempre para voltar à conversa: se a IA escolhida aqui não estiver pronta, fica a que já estava.
  $('continue').disabled = testing || preparing || !usable() && !(!first && config.ready[config.provider]);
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
  renderPrefs(); showName(); renderGuide(); renderUpdate();
}

const usable = () => !!config.ready[chosen] && (chosen !== 'openskydive' || chosenEngine() === (config.skydive.engine === 'local' ? config.skydive.model : 'groq'));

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
}
// Continuar com a IA deste PC quando a escolhida falhar: só depois de testada aqui.
function renderFallback() {
  const able = info.localReady || !!pc?.models[config.skydive.model]?.installed && !!config.skydive.tested[config.skydive.model];
  $('fallback').hidden = chosen === 'openskydive' && chosenEngine() !== 'groq';
  $('opt-fallback').checked = config.fallback && able; $('opt-fallback').disabled = !able;
  $('fallback-hint').textContent = t(able ? 'fallbackHint' : 'fallbackNeeds');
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
$('opt-fallback').addEventListener('change', (e) => change({ fallback: e.target.checked }));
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
  paint(withParty(look, config.party)); renderParty();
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
  const his = config.pointer === 'user'; document.querySelector(`[name=pointer][value=${his ? 'user' : 'own'}]`).checked = true;
  $('pointer-hint').textContent = t(his ? 'pointerUserHint' : 'pointerOwnHint'); $('fix-mouse').textContent = t(his ? 'fix_keyboard' : 'fix_mouse');
}
for (const k of ['main', 'wave', 'background']) {
  $(`color-${k}`).addEventListener('input', (e) => paint({ ...config.appearance, [k]: e.target.value })); // pré-visualiza logo
  $(`color-${k}`).addEventListener('change', (e) => change({ appearance: { [k]: e.target.value } }));
}
$('opt-dim').addEventListener('input', (e) => paint({ ...config.appearance, dim: Number(e.target.value) }));
$('opt-dim').addEventListener('change', (e) => change({ appearance: { dim: Number(e.target.value) } }));
$('opt-text-size').addEventListener('change', (e) => change({ appearance: { size: e.target.value } }));
$('pointers').addEventListener('change', (e) => change({ pointer: e.target.value }));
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
  showName();
});
$('user-say').addEventListener('change', async (e) => { config = await sky.userSay(e.target.value.trim()); e.target.value = config.userSay; });
$('try-name').addEventListener('click', async () => {
  if (document.activeElement !== $('user-say')) config = await sky.userSay($('user-say').value.trim());
  const audio = await sky.tryVoice(config.language === 'en' ? 'en' : 'pt', true).catch(() => null);
  if (!audio) { $('name-hint').textContent = t('e_novoice'); return; }
  player.stop(); player.add(audio);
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
  if (code === 'ratelimit' && (wait || /resets/.test(detail))) return `${t('e_ratelimit')} ${wait ? t('waitFor', span(wait)) : t('serviceSays', detail)}`;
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
  if (await guideNext()) return;
  if (config.wakeMode === 'wake' && config.wakeWord === 'custom' && !config.wakeCustom) { if (!first) openTab('wake'); $('wake-error').textContent = t('wakeShort'); $('wake-custom').focus(); return; }
  if (config.provider !== chosen && usable()) config = await sky.settings({ provider: chosen });
  openTalk();
});

/* ---------- conversa ---------- */
function welcome() {
  if (config.userName) addLine('assistant greet', greetLine());
  addLine('note', t('empty'));
}
const PAGES = ['setup', 'plugins', 'help', 'gaming', 'talk'];
function showPage(id) { for (const p of PAGES) { $(p).hidden = p !== id; const b = $(`open-${p}`); if (b && p !== 'setup') { if (p === id) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); } } }
async function openTalk() {
  if (!config.provider || !config.ready[config.provider]) return openSetup();
  const already = !$('talk').hidden;
  stopMicTest(); hideTip();
  showPage('talk'); $('side').hidden = false;
  if (first) { first = false; openTab('general'); fitSide(); loadChats(); }
  sky.talking(true);
  translatePage(); renderSide();
  if (already) return;
  if (!$('log').childElementCount) welcome();
  if (game?.on) { loading = null; await setMic(true); return; }
  loading = t('loading'); render();
  await setMic(true);
  await sky.warmUp();
  loading = null; render();
}
function leaveTalk() {
  if ($('talk').hidden) return;
  stopRing(); if (holding) { holding = held = false; clearTimeout(lastTimer); sky.hold('cancel'); }
  sky.stop(); setMic(false); sky.talking(false);
  $('talk').hidden = true;
}
function openSetup() {
  leaveTalk();
  chosen = config.provider;
  engine = null; showLocal('');
  if (chosen === 'openskydive') openSkydive();
  showPage('setup');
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

let reply = null, answeredBy = '';
function addLine(kind, text) {
  const p = document.createElement('p');
  p.className = kind; p.textContent = text;
  $('log').append(p);
  while ($('log').childElementCount > 300) $('log').firstChild.remove();
  scrollLog();
  return p;
}
const scrollLog = () => { $('log').scrollTop = $('log').scrollHeight; };

let quiet = null; // chamada, toque ou pausa em curso
function closePause() { $('pause-menu').hidden = true; $('pause').setAttribute('aria-expanded', 'false'); }
$('pause').addEventListener('click', () => { const open = $('pause-menu').hidden; $('pause-menu').hidden = !open; $('pause').setAttribute('aria-expanded', String(open)); if (open) $('pause-menu').firstElementChild.focus(); });
$('pause-menu').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { closePause(); sky.pause(Number(b.dataset.minutes)); } });
$('pause-menu').addEventListener('keydown', (e) => { if (e.key === 'Escape') { closePause(); $('pause').focus(); } });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.pause')) closePause(); });
// A retomar, o microfone volta a ficar como estava. Só o liga quem carrega no botão do microfone ou no atalho.
function talkNow() { const paused = quiet?.why === 'pause'; sky.resume(); if (paused) setMic(true); }
$('resume').addEventListener('click', () => { audioContext().resume(); sky.resume(); });

function render() {
  const busy = ['transcribing', 'thinking', 'speaking'].includes(state), inGame = game?.shut && !gameTalk && !busy && !held;
  const still = quiet && (micOn || quiet.why === 'pause') ? quiet : null;
  const shown = held ? (mic ? 'hearing' : 'loading') : busy ? state : loading ? 'loading' : still ? `quiet_${still.why}` : inGame ? 'game' : !micOn && !gameTalk ? 'muted' : translator.on && ['waiting', 'listening'].includes(state) ? 'translator' : translator.on && state === 'thinking' ? 'translating' : state;
  $('translate').textContent = t(translator.on ? 'translatorOff' : 'translatorOn'); $('translate').setAttribute('aria-pressed', String(translator.on)); $('translate').hidden = !!still || !!game?.on;
  $('resume').hidden = !still; $('pause').hidden = !!still; if (still) { $('resume').textContent = t(still.why === 'pause' ? 'resume' : 'listenAnyway'); closePause(); }
  $('status').textContent = t(`s_${shown}`);
  const left = !loading && !still && ['waiting', 'listening', 'transcribing', 'translator'].includes(shown) && speechLeft();
  $('substatus').textContent = left ? t(shown === 'transcribing' ? 'speechWait' : 'speechBetter', left[1]) : Date.now() - strangerAt < 3500 && ['waiting', 'listening'].includes(shown) ? t('stranger') : shown === 'quiet_pause' ? (still.until === -1 ? t('pauseForever') : t('pauseTill', new Date(still.until).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))) : shown.startsWith('quiet_') ? t(`d_${shown}`, still.name || (STRINGS.pt[`app_${still.id}`] ? t(`app_${still.id}`) : still.id)) : shown === 'loading' ? loading || '' : held ? t('d_held') : searching && state === 'thinking' ? t('searching') : shown === 'game' ? t(game.shortcut ? 'd_game' : 'd_gameButton', shortcutText()) : STRINGS.pt[`d_${shown}`] ? t(`d_${shown}`, wakePhrase()).replace('{1}', shortcutText()) : '';
  $('mic').setAttribute('aria-pressed', micOn);
  $('mic').classList.toggle('held', held);
  $('mic').setAttribute('aria-label', t(micOn ? 'micOff' : 'micOn'));
  $('mic').dataset.tip = micOn ? 'micOff' : 'micOn';
}

sky.onEvent(({ type, data }) => {
  if (type === 'quiet') { quiet = data; render(); micQueue = micQueue.then(syncMic); }
  else if (type === 'state') { state = data; if (gameTalk && data === 'waiting') endGameTalk(); if (data !== 'thinking') searching = false; render(); }
  else if (type === 'user') { reply = null; addLine('user', data); }
  else if (type === 'delta') {
    if (!reply && !data.trim()) return;
    if (!reply) { reply = addLine('assistant', ''); if (answeredBy) reply.dataset.by = whoAnswered(answeredBy); }
    reply.textContent = (reply.textContent + data).replace(/\*\*/g, '').replace(/\s*\(?\[[^\]]*\]\(https?:[^)]*\)\)?/g, '');
    scrollLog();
  } else if (type === 'reply-end') reply = null;
  else if (type === 'by') answeredBy = data;
  else if (type === 'fallback') addLine('note', `${t(data.code === 'network' ? 'fb_network' : data.code === 'ratelimit' ? 'fb_ratelimit' : 'fb_other', nameOf(data.from))} ${t('fb_local')}`);
  else if (type === 'seen') { seen = data; if (config) fallSnow(); }
  else if (type === 'searching') { searching = true; render(); }
  else if (type === 'action') addLine('note', t(`a_${data.name}`, data.label));
  else if (type === 'stranger') { strangerAt = Date.now(); render(); setTimeout(render, 3600); }
  else if (type === 'wake') chime();
  else if (type === 'audio') player.add(data);
  else if (type === 'audio-end') player.end();
  else if (type === 'audio-stop') player.stop();
  else if (type === 'audio-duck') player.yield(data);
  else if (type === 'error') addLine('bad', errorText(data) + (data.offer ? ` ${t('fb_offer')}` : ''));
  else if (type === 'notice') addLine('note', t(`n_${data.code}`));
  else if (type === 'download') { if (loading) { loading = data.pct < 100 ? t('download', data.pct) : t('loading'); render(); } }
  else if (type === 'loading-ai') { loading = t('loadingAi'); render(); }
  else if (type === 'local-progress') showLocal(t(`local_${data.step}`, data.pct));
  else if (type === 'config') { config = data; if (mic?.gain) mic.gain.gain.value = micGain(); if ($('setup').hidden) { renderLook(); showName(); render(); } else renderSetup(); }
  else if (type === 'talk-key') { // atalho: ouvir já; se já estava a ouvir, desliga
    if (game?.shut) return void gameKey();
    if ($('talk').hidden) return;
    if (quiet && (micOn || quiet.why === 'pause')) talkNow();
    else if (!micOn) setMic(true).then(() => sky.wake()); else if (state === 'waiting') sky.wake(); else setMic(false);
  }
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

function setVolume(v) { if (outVolume) outVolume.gain.value = (v / 100) ** 1.6 * (player.way === 'low' ? 0.3 : 1); }
// Dois toques curtos: "estou a ouvir-te". Um temporizador repete-os.
function chime(times = 1) {
  const ctx = audioContext();
  ctx.resume();
  if (times === 1 && !game?.on && partyOn() && config.seasonSounds) return jingle(ctx);
  for (let i = 0; i < times; i++) [[660, i * 0.5], [990, i * 0.5 + 0.09]].forEach(([freq, at]) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), when = ctx.currentTime + at;
    o.frequency.value = freq;
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime((times > 1 ? 0.2 : 0.08) * (game?.on ? 0.4 : 1), when + 0.01); g.gain.exponentialRampToValueAtTime(0.001, when + 0.16);
    o.connect(g).connect(times > 1 ? ctx.destination : outVolume); o.start(when); o.stop(when + 0.18);
  });
}

// Toca as frases seguidas, por ordem de chegada.
const player = {
  gen: 0, chain: Promise.resolve(), source: null, el: null, way: '', free: null, waiting: null,
  // Alguém falou por cima: 'low' baixa o som, 'hold' para onde está, '' continua.
  yield(way) {
    if (this.way === way) return; const was = this.way; this.way = way; setVolume(config.volume);
    if (way === 'hold') { this.waiting = new Promise((r) => { this.free = r; }); this.el?.pause(); out?.suspend(); }
    else if (was === 'hold') { this.free?.(); this.free = this.waiting = null; out?.resume(); this.el?.play().catch(() => {}); }
  },
  add({ bytes, rate = 1 }) {
    const gen = this.gen;
    this.chain = this.chain.then(async () => {
      if (gen !== this.gen) return;
      while (this.waiting && gen === this.gen) await this.waiting;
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
    this.el = el;
    try { await new Promise((done, fail) => { this.source = { stop() { el.pause(); done(); } }; el.onended = done; el.onerror = () => fail(new Error('audio')); el.play().catch(fail); }); }
    finally { this.el = null; node.disconnect(); URL.revokeObjectURL(url); }
  },
  end() { const gen = this.gen; this.chain = this.chain.then(() => { if (gen === this.gen) sky.playbackDone(); }); },
  stop() { this.gen++; this.yield(''); try { this.source?.stop(); } catch {} this.source = null; },
};

let strangerAt = 0; // ouviu uma voz que não conhece: di-lo por baixo do estado, uns segundos
let mic = null, micMeter = null, micQueue = Promise.resolve();
function setMic(on) {
  micQueue = micQueue.then(() => switchMic(on));
  return micQueue;
}
// Se o microfone escolhido não estiver ligado, usa o do Windows.
// Ruído: Desligado deixa o som como está; Normal tira o ruído de fundo; Forte tira também tudo o que o PC está a tocar e, conhecendo o volume da voz, ignora o que vem de longe.
const myVoice = () => (config.noise === 'strong' && config.micVoice?.[config.micId || 'default']) || 0;
const micGain = () => { const v = myVoice(); return v ? Math.min(16, Math.max(0.25, 0.06 / v)) : 1; }; // 0.06 = VOICE em src/vad.js
const micAsk = (x) => navigator.mediaDevices.getUserMedia({ audio: { ...(config.micId ? { deviceId: { ideal: config.micId } } : {}), channelCount: 1, ...x } });
async function openMic(steady = !!myVoice()) {
  const x = { echoCancellation: true, noiseSuppression: config.noise !== 'off', autoGainControl: !steady };
  if (config.noise === 'strong') try { return await micAsk({ ...x, echoCancellation: 'all' }); } catch (e) { console.warn(e); } // sem isto neste PC, fica como no Normal
  return micAsk(x);
}
async function switchMic(on) {
  micOn = on;
  await syncMic();
  sky.mic(micOn);
  render();
}
// Durante uma chamada ou pausa larga mesmo o microfone, sem esquecer que estava ligado.
async function syncMic() {
  const on = (micOn && !quiet && !game?.shut) || holding || (gameTalk && !quiet); // segurar vale mesmo silenciado, em chamada ou em pausa
  if (on && !mic) {
    try {
      const stream = await openMic();
      const ctx = new AudioContext({ sampleRate: 16000 });
      mic = { stream, ctx };
      await ctx.audioWorklet.addModule('mic-worklet.js');
      const src = mic.gain = ctx.createGain(); src.gain.value = micGain();
      ctx.createMediaStreamSource(stream).connect(src);
      micMeter = ctx.createAnalyser(); micMeter.fftSize = 512;
      const framer = new AudioWorkletNode(ctx, 'framer', { numberOfOutputs: 0 });
      framer.port.onmessage = (e) => { if ((micOn && !quiet && !game?.shut) || holding || gameTalk) sky.frame(e.data); };
      src.connect(micMeter); src.connect(framer);
      // Desligaram o microfone (uns auscultadores, por exemplo): passa para o do Windows.
      stream.getTracks()[0].onended = () => { closeMic(); setTimeout(() => setMic(micOn), 700); };
      if (held) render(); // só agora está mesmo a ouvir
    } catch (e) { console.error(e); closeMic(); addLine('bad', t('e_mic')); micOn = false; sky.mic(false); render(); }
  } else if (!on) closeMic();
}
function closeMic() {
  mic?.stream.getTracks().forEach((tr) => { tr.onended = null; tr.stop(); });
  mic?.ctx.close();
  mic = micMeter = null;
}

/* ---------- mostrador: a tua voz entra para dentro, a do assistente sai para fora ---------- */
const TICKS = 96;
const levels = new Float32Array(TICKS);
const bins = new Uint8Array(256);
const calm = matchMedia('(prefers-reduced-motion: reduce)');

let drawnAt = 0;
function draw(now) {
  // Escondida ou minimizada não desenha. À espera desenha menos vezes, para poupar o processador.
  if (!seen || $('talk').hidden) { setTimeout(() => requestAnimationFrame(draw), 250); return; }
  if (game?.on && !held && !gameTalk && state === 'waiting' && now - drawnAt < 1000) { setTimeout(() => requestAnimationFrame(draw), 900); return; } // num jogo, quase parado
  requestAnimationFrame(draw);
  if (now - drawnAt < (['speaking', 'hearing', 'thinking', 'transcribing'].includes(state) ? 30 : 60)) return;
  drawnAt = now;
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
  drawLights(g, unit, now);
  for (let i = 0; i < TICKS; i++) {
    const mirrored = i < TICKS / 2 ? i : TICKS - 1 - i;
    let v = bins[2 + Math.floor(mirrored * (speaking ? 1 : 1.6))] / 255;
    if (waiting) v = calm.matches ? 0.25 : Math.max(0, Math.cos((i / TICKS) * Math.PI * 2 - now / 260)) ** 8 * 0.6;
    levels[i] += (v - levels[i]) * (v > levels[i] ? 0.7 : 0.3);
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
  config = info.config; quiet = info.quiet; game = info.game; update = info.update; translator = info.translator; seen = info.seen || !document.hidden;
  chosen = config.provider || 'groq';
  if (config.appearance.image) backgroundUrl = await sky.background();
  renderLook();
  requestAnimationFrame(draw);
  if (config.provider && config.ready[config.provider]) openTalk();
  else { $('setup').hidden = false; renderSetup(); renderStartup(); if (chosen === 'openskydive') openSkydive(); }
});
