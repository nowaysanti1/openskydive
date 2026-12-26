'use strict';
const { clipboard, app, BrowserWindow, ipcMain, safeStorage, session, shell, utilityProcess, globalShortcut, Menu, screen, dialog, nativeImage, systemPreferences } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Config } = require('./config');
const { WinHelper } = require('./winhelper');
const { createTools } = require('./tools');
const { startMcp } = require('./mcp');
const { Conversation } = require('./conversation');
const cloud = require('./cloudspeech');
const ollama = require('./providers/ollama');
const { localPrompt } = require('./providers/openskydive');
const { Memory } = require('./memory');
const vision = require('./vision');
const { assess, GB } = require('./pccheck');
const { providers, ownersOf } = require('./providers');
const { activePhrase, cleanPhrase } = require('./wake');
const { mergeAppearance, DEFAULT, ZOOM } = require('./appearance');

const UI = path.join(__dirname, '..', 'ui', 'index.html');
const SHORTCUT = 'Control+Shift+Space';
const NUMBERS = path.join(__dirname, '..', 'ui', 'numbers.html');
const { Browser } = require('./browser');
const CURSOR = path.join(__dirname, '..', 'ui', 'cursor.html');
const OVERLAY = path.join(__dirname, '..', 'ui', 'overlay.html');
const WAKE_LIMIT = { low: -5, normal: -6, high: -6.8 };
// O nome e o argumento têm de ser iguais ao ligar, ao ler e em build/installer.nsh.
const LOGIN_ITEM = { name: 'OpenSkydive', args: ['--hidden'] };
const startedHidden = process.argv.includes('--hidden');
const KEY_PAGES = {
  ollama: 'https://ollama.com/download',
  openskydive: 'https://console.groq.com/keys',
  groq: 'https://console.groq.com/keys',
  claude: 'https://platform.claude.com/settings/keys',
  claudecode: 'https://code.claude.com/docs/en/setup',
  gemini: 'https://aistudio.google.com/apikey',
  grok: 'https://console.x.ai',
  openai: 'https://platform.openai.com/api-keys',
};

if (process.env.OPENSKYDIVE_DATA) app.setPath('userData', process.env.OPENSKYDIVE_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(start).catch((e) => { console.error(e); app.exit(1); });

let win, overlay;
app.on('second-instance', () => { if (win) { win.restore(); win.show(); win.focus(); } });

async function start() {
  const config = new Config(app.getPath('userData'), safeStorage);
  const memory = new Memory(app.getPath('userData'), safeStorage);
  const view = () => ({ ...config.view(), userName: memory.name });
  const helper = new WinHelper();
  const send = (type, data) => { if (win && !win.isDestroyed()) win.webContents.send('event', { type, data }); };
  const sendOverlay = (data) => { if (overlay && !overlay.isDestroyed()) overlay.webContents.send('overlay', data); };

  /* ---------- voz ---------- */
  const worker = (role, arg) => {
    const w = utilityProcess.fork(path.join(__dirname, 'speech-worker.js'), [role, arg], { serviceName: `OpenSkydive ${role}`, stdio: 'inherit' });
    return w;
  };
  const vad = worker('vad', path.join(__dirname, '..', 'assets', 'silero_vad_v5.onnx').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'));
  let vadReady = false;

  let stt = null, sttId = 0;
  const sttPending = new Map();
  function localStt(pcm, { lang = null, phrase = null, size = config.data.localSize } = {}) {
    if (!stt) {
      const w = worker('stt', path.join(app.getPath('userData'), 'models'));
      stt = w;
      w.on('message', (m) => {
        if (m.type === 'progress') return send('download', m.pct);
        const p = sttPending.get(m.id);
        sttPending.delete(m.id);
        m.error ? p?.reject(Object.assign(new Error(m.error), { code: 'localstt' })) : p?.resolve(m.value);
      });
      w.on('exit', () => {
        if (stt === w) stt = null;
        for (const p of sttPending.values()) p.reject(Object.assign(new Error('worker'), { code: 'localstt' }));
        sttPending.clear();
      });
    }
    return new Promise((resolve, reject) => {
      const id = ++sttId;
      sttPending.set(id, { resolve, reject });
      stt.postMessage({ id, pcm, lang, phrase, size });
    });
  }

  // A OpenSkydive AI pela internet ouve com o Whisper do Groq; no modo local nada sai do PC.
  const speechProvider = () => (config.data.provider !== 'openskydive' ? config.data.provider : config.data.skydive.engine === 'groq' ? 'groq' : null);
  const usesCloudHearing = () => config.data.hearing === 'auto' && !!cloud.transcribe[speechProvider()];
  const creds = () => {
    const p = config.data.provider;
    const own = p === 'openskydive' ? { skydive: config.data.skydive, memory: memory.facts, memoryTools: tools.memoryDefinitions } : {};
    return { key: config.key(p), model: config.data.models[p === 'openskydive' ? 'groq' : p], ...own };
  };

  const warned = new Set();
  const warnOnce = (code, detail) => { if (!warned.has(code)) { warned.add(code); send('notice', { code, detail }); } };

  async function transcribe(pcm, lang, signal) {
    if (usesCloudHearing()) {
      try { return await cloud.transcribe[speechProvider()]({ ...creds(), pcm, lang, signal, hint: wakePhrase() }); }
      catch (e) { if (signal.aborted) throw e; warnOnce('hearingfallback', e.message); }
    }
    return (await localStt(pcm, { lang })).text;
  }
  const wakePhrase = () => activePhrase(config.data);
  // Sempre neste PC: antes de seres reconhecido, nenhum som sai daqui.
  const detectWake = async (pcm, phrase) => {
    const score = await localStt(pcm, { phrase, size: 'fast' });
    return score >= WAKE_LIMIT[config.data.wakeLevel];
  };

  let voices = null;
  async function synthesize(text, lang, signal) {
    const { voice, provider } = config.data;
    if (voice === 'auto' && cloud.speak[provider] && !warned.has('voicefallback')) {
      try { return await cloud.speak[provider]({ ...creds(), text, lang, signal }); }
      catch (e) { if (signal.aborted) throw e; warnOnce('voicefallback', e.message); }
    }
    voices ||= await helper.call('voices');
    const pick = voices.find((v) => v.lang === (lang === 'pt' ? 'pt-PT' : 'en-GB')) || voices.find((v) => v.lang.startsWith(lang));
    if (!pick) warnOnce(`novoice-${lang}`);
    const v = pick || voices[0];
    if (!v) return null;
    return Buffer.from(await helper.call('tts', { text, voice: v.id, rate: 1.1 }), 'base64');
  }

  /* ---------- conversa ---------- */
  /* ---------- rato e teclado ---------- */
  let controlling = false, numbersWin = null;
  const controlHelper = new WinHelper('control.ps1', (m) => {
    if (m.event !== 'stopped' || !controlling) return;
    tools.cancel(true); convo.interrupt(); convo.rest();
    send('notice', { code: `stopped-${m.why}` });
  });
  const ghost = (o) => { // desenho por cima do ecrã: não apanha cliques nem o teclado
    const w = new BrowserWindow({ show: false, frame: false, transparent: true, resizable: false, skipTaskbar: true, focusable: false, alwaysOnTop: true, hasShadow: false, title: 'OpenSkydive', ...o,
      webPreferences: { partition: 'overlay', preload: path.join(__dirname, 'overlay-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false } });
    w.setAlwaysOnTop(true, 'screen-saver');
    w.setIgnoreMouseEvents(true);
    return w;
  };
  let cursorWin = null, cursorAt = null, cursorTimer = null;
  const HOT = 33, SIZE = 88; // a ponta da seta dentro do desenho (ui/cursor.html)
  const sendCursor = (data) => { if (cursorWin && !cursorWin.isDestroyed()) cursorWin.webContents.send('overlay', data); };
  function hideCursor() { // enquanto pensa fica à vista, a pulsar
    clearTimeout(cursorTimer);
    cursorTimer = setTimeout(() => {
      if (convo.state === 'thinking') return hideCursor();
      if (cursorWin && !cursorWin.isDestroyed()) cursorWin.hide();
    }, 4000);
  }
  async function moveCursor({ x, y, dip, press }) {
    const to = dip ? { x, y } : screen.screenToDipPoint({ x: Math.round(x), y: Math.round(y) });
    clearTimeout(cursorTimer);
    if (!cursorWin || cursorWin.isDestroyed()) {
      cursorWin = ghost({ width: SIZE, height: SIZE }); await cursorWin.loadFile(CURSOR);
      sendCursor({ main: mergeAppearance(config.data.appearance, {}).main, thinking: convo.state === 'thinking' });
    }
    const put = (px, py) => { if (!cursorWin.isDestroyed()) cursorWin.setBounds({ x: Math.round(px) - HOT, y: Math.round(py) - HOT, width: SIZE, height: SIZE }); };
    const from = cursorAt || { x: to.x + 120, y: to.y + 90 }, far = Math.hypot(to.x - from.x, to.y - from.y);
    // Arranca e trava devagar; caminhos longos demoram um pouco mais. Sem animações no Windows, vai direto.
    const ms = systemPreferences.getAnimationSettings().prefersReducedMotion ? 0 : Math.min(420, 180 + far * 0.25), t0 = performance.now();
    if (ms) put(from.x, from.y); else put(to.x, to.y);
    cursorWin.showInactive();
    for (let t = 0; ms && t < 1;) {
      await new Promise((r) => setTimeout(r, 8));
      t = Math.min(1, (performance.now() - t0) / ms);
      const k = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      put(from.x + (to.x - from.x) * k, from.y + (to.y - from.y) * k);
    }
    cursorAt = to;
    if (press) sendCursor({ press: true });
    hideCursor();
  }
  // O Chrome só do OpenSkydive, com o seu próprio perfil.
  const browser = new Browser({ profile: path.join(app.getPath('userData'), 'chrome'),
    hold: (pid) => controlHelper.call('hold', { pid, ms: 2500 }).catch(() => {}),
    showTab: (pid) => controlHelper.call('last-tab', { pid }).catch(() => {}) });
  async function showNumbers(data) {
    if (!data) { if (numbersWin && !numbersWin.isDestroyed()) numbersWin.hide(); return; }
    if (!numbersWin || numbersWin.isDestroyed()) {
      numbersWin = ghost({});
      await numbersWin.loadFile(NUMBERS);
    }
    const { window: w, items } = data;
    const dip = screen.screenToDipRect(null, { x: w.x, y: w.y, width: w.w, height: w.h });
    const k = dip.width / w.w;
    numbersWin.setBounds(dip);
    numbersWin.webContents.send('overlay', { items: items.map((i) => ({ n: i.n, x: Math.round((i.x - w.x) * k), y: Math.round((i.y - w.y) * k) })) });
    numbersWin.showInactive();
  }
  const controlDeps = {
    helper: controlHelper, browser, clipboard: (t) => clipboard.writeText(t),
    stopKey: Number(process.env.OPENSKYDIVE_STOP_KEY) || 0, // os testes usam uma tecla sem função em vez do Esc
    only: Number(process.env.OPENSKYDIVE_CONTROL_ONLY) || 0, // os testes limitam-se à sua própria janela
    ui: {
      cursor: moveCursor,
      mouse: () => screen.dipToScreenPoint(screen.getCursorScreenPoint()),
      numbers: (d) => { showNumbers(d).catch((e) => send('error', { code: 'other', detail: e.message })); },
      controlling: (v) => { controlling = v; sendOverlay({ control: v }); send('control', v); updateOverlay(); },
      // O indicador fica à vista, mas não pode tapar o sítio onde se vai clicar.
      avoid: (x, y) => {
        if (!overlay || overlay.isDestroyed()) return;
        const p = screen.screenToDipPoint({ x, y }), b = overlay.getBounds();
        if (p.x < b.x - 10 || p.x > b.x + b.width + 10 || p.y < b.y - 10 || p.y > b.y + b.height + 10) return;
        const a = screen.getDisplayNearestPoint(p).workArea;
        overlay.setPosition(p.x > a.x + a.width / 2 ? a.x + 16 : a.x + a.width - b.width - 16, b.y);
      },
    },
    locate: async ({ win: w, target, shot }) => {
      const p = config.data.provider === 'openskydive' ? speechProvider() : config.data.provider;
      if (!config.data.screenImage || !vision.canSee(p)) return null;
      const at = await vision.locate(p, { key: config.key(p), model: config.data.models[p], jpeg: await shot(), target }).catch((e) => { warnOnce('visionfail', e.message); return null; });
      return at && { x: Math.round(w.x + at.x * w.w), y: Math.round(w.y + at.y * w.h) };
    },
  };
  const tools = createTools({ controlDeps, helper, openExternal: (u) => shell.openExternal(u), onAction: (a) => send('action', a), memory,
    nameChanged: () => send('config', view()),
    announce: (label) => convo.sayNow?.({ pt: `Vou abrir ${label} como administrador. Confirma na janela do Windows.`, en: `I'll open ${label} as administrator. Please confirm in the Windows prompt.` }),
    // Num ajudante à parte: fica à espera da resposta da pessoa, e a voz não pode ficar presa com ele.
    elevate: async (app) => { const h = new WinHelper(); try { return await h.call('open-admin', { app }); } finally { h.stop(); } },
    setWake: ({ word, phrase }) => {
    config.update({ wakeMode: 'wake', wakeWord: word, ...(word === 'custom' ? { wakeCustom: phrase } : {}) });
    send('config', view());
  } });
  const mcp = await startMcp(tools);
  let micOn = false;
  const convo = new Conversation({
    settings: () => ({ language: config.data.language, wake: wakePhrase(), name: memory.name, chat: creds() }),
    provider: () => providers[config.data.provider],
    tools, mcp: mcp.config, transcribe, synthesize, detectWake,
    emit: (type, data) => {
      if (type === 'state') { vad.postMessage({ type: 'guard', on: data === 'speaking' }); sendOverlay({ state: data }); sendCursor({ thinking: data === 'thinking' }); updateOverlay(); }
      send(type, data);
    },
  });

  vad.on('message', (m) => {
    if (m.type === 'ready') { vadReady = true; send('vad-ready'); return; }
    if (m.type === 'error') { send('error', { code: 'vad', detail: m.error }); return; }
    if (!micOn) return;
    if (m.type === 'start') convo.onSpeechStart();
    else if (m.type === 'end') convo.onUtterance(m.pcm);
  });

  /* ---------- pedidos da interface ---------- */
  const fromUi = (e) => e.senderFrame?.url.startsWith(pathToFileURL(UI).href);
  const handle = (name, fn) => ipcMain.handle(name, (e, ...a) => { if (!fromUi(e)) throw new Error('origem'); return fn(...a); });
  const on = (name, fn) => ipcMain.on(name, (e, ...a) => { if (fromUi(e)) fn(...a); });

  let shortcutOk = false;
  // Lê sempre do Windows: também pode ser desligado no Gestor de Tarefas.
  const startupState = () => {
    if (!app.isPackaged) return null;
    // `openAtLogin` dá falso mesmo com a entrada criada; `launchItems` traz também o estado do Gestor de Tarefas.
    return app.getLoginItemSettings(LOGIN_ITEM).launchItems.some((i) => i.name === LOGIN_ITEM.name && i.enabled);
  };
  handle('startup', (value) => {
    if (typeof value === 'boolean' && app.isPackaged) app.setLoginItemSettings({ ...LOGIN_ITEM, openAtLogin: value, enabled: value });
    return startupState();
  });
  /* ---------- OpenSkydive AI neste PC ---------- */
  let gpus = null, preparing = null;
  async function pcCheck() {
    gpus ||= await helper.call('gpus').catch(() => []);
    let dir = ollama.modelsDir();
    while (!fs.existsSync(dir) && path.dirname(dir) !== dir) dir = path.dirname(dir);
    const disk = fs.statfsSync(dir);
    const pc = { ram: os.totalmem(), free: os.freemem(), gpus, disk: disk.bavail * disk.bsize };
    const models = {};
    for (const [id, m] of Object.entries(ollama.MODELS)) {
      const model = { ...m, installed: ollama.isInstalled(id) };
      const speed = config.data.skydive.tested[id] || null;
      models[id] = { installed: model.installed, download: m.download, speed, ...assess({ ...pc, loaded: await ollama.loaded(id) }, model, speed) };
    }
    return { ram: pc.ram, free: pc.free, disk: pc.disk, gpu: Object.values(models)[0].gpu, ollama: !!ollama.findExe(), models };
  }
  handle('pc-check', pcCheck);
  handle('prepare-local', async (model, allowDownload) => {
    if (!Object.hasOwn(ollama.MODELS, model)) throw new Error('model');
    if (preparing) return { ok: false, code: 'other' };
    const ctl = preparing = new AbortController();
    const progress = (step, pct) => send('local-progress', { step, pct });
    try {
      progress('starting');
      if (!ollama.isInstalled(model)) {
        if (allowDownload !== true) return { ok: false, code: 'nodownload' };
        const { disk } = await pcCheck();
        if (disk < ollama.MODELS[model].download + GB) return { ok: false, code: 'nospace' };
        await ollama.pull(model, (pct) => progress('download', pct), ctl.signal);
      }
      progress('measuring');
      const en = config.data.language === 'en';
      const speed = await ollama.measure(model, localPrompt(config.data.language, memory.facts, memory.name), en ? 'What is the capital of Portugal? (Reply in English.)' : 'Qual é a capital de Portugal? (Responde em português de Portugal.)', ctl.signal);
      config.update({ provider: 'openskydive', skydive: { ...config.data.skydive, engine: 'local', model, tested: { ...config.data.skydive.tested, [model]: speed } } });
      warned.clear();
      return { ok: true, config: view() };
    } catch (e) { return { ok: false, code: ctl.signal.aborted ? 'canceled' : e.code || 'other', detail: e.message }; }
    finally { preparing = null; }
  });
  handle('cancel-local', () => { preparing?.abort(); });
  handle('user-name', (value) => (typeof value === 'string' && memory.setName(value) === null ? null : view()));
  handle('memory', (action, fact) => {
    if (action === 'clear') { memory.clear(); send('config', view()); }
    else if (action === 'remove') memory.forget(String(fact));
    return memory.facts;
  });
  handle('init', () => ({ config: view(), vadReady, shortcut: shortcutOk, claudeCode: !!providers.claudecode.findClaude() }));
  handle('test-key', async (provider, key) => {
    if (!Object.hasOwn(providers, provider)) throw new Error('provider');
    const k = String(key || '').trim() || config.key(provider);
    const owners = ownersOf(k);
    if (owners && !owners.includes(provider)) return { ok: false, code: 'wrongservice', detail: owners[0] };
    if (!k && provider !== 'claudecode') return { ok: false, code: 'empty' };
    try {
      const r = await providers[provider].test(k);
      config.accept(provider, k, r);
      warned.clear();
      return { ok: true, config: view() };
    } catch (e) { return { ok: false, code: e.code || 'other', detail: e.message }; }
  });
  handle('forget-key', (provider) => { config.forget(provider); return view(); });
  handle('settings', (patch) => {
    const allowed = { language: ['pt', 'en', 'auto'], voice: ['auto', 'windows'], hearing: ['auto', 'local'], localSize: ['accurate', 'fast'],
      wakeMode: ['wake', 'always'], wakeWord: ['jarvis', 'skydive', 'openskydive', 'custom'], wakeLevel: ['low', 'normal', 'high'], overlay: [true, false], screenImage: [true, false] };
    for (const [k, v] of Object.entries(patch)) {
      if (allowed[k]?.includes(v)) config.data[k] = v;
      else if (k === 'provider' && Object.hasOwn(providers, v) && config.isReady(v)) config.data.provider = v;
      else if (k === 'model' && view().modelLists[config.data.provider]?.includes(v)) config.data.models[config.data.provider === 'openskydive' ? 'groq' : config.data.provider] = v;
      else if (k === 'skydive') {
        const s = config.data.skydive;
        if (['groq', 'local'].includes(v?.engine)) s.engine = v.engine;
        if (Object.hasOwn(ollama.MODELS, v?.model)) s.model = v.model;
        if (typeof v?.offline === 'boolean') s.offline = v.offline;
      }
      else if (k === 'wakeCustom') config.data.wakeCustom = cleanPhrase(v) || config.data.wakeCustom;
      else if (k === 'appearance') { config.data.appearance = mergeAppearance(config.data.appearance, v || {}); applyAppearance(); }
    }
    config.save();
    sendOverlay({ language: config.data.language });
    updateOverlay();
    if ('provider' in patch) warned.clear();
    return view();
  });
  // Prepara já o que for lento, para a primeira frase não esperar.
  handle('warm-up', async () => {
    helper.call('voices').then((v) => { voices = v; }).catch((e) => send('error', { code: 'other', detail: e.message }));
    try {
      if (wakePhrase()) await localStt(null, { size: 'fast' });
      if (!usesCloudHearing()) await localStt(null);
      const s = config.data.skydive;
      if (config.data.provider === 'openskydive' && s.engine === 'local') {
        send('loading-ai');
        await ollama.warm(s.model, localPrompt(config.data.language, memory.facts, memory.name)).catch((e) => send('error', { code: e.code, detail: e.message }));
      }
      return true;
    } catch (e) { send('error', { code: 'localstt', detail: e.message }); return false; }
  });
  handle('key-page', (p) => { if (Object.hasOwn(KEY_PAGES, p)) return shell.openExternal(KEY_PAGES[p]); });
  on('mic', (value) => {
    micOn = !!value;
    vad.postMessage({ type: 'reset' });
    if (!micOn || !convo.busy) convo.sleep(); // ligar o microfone não cancela um pedido já feito
    sendOverlay({ mic: micOn });
    updateOverlay();
  });
  on('frame', (frame) => { if (micOn && vadReady && frame?.length === 512) vad.postMessage({ type: 'frame', frame }); });
  on('text', (t) => { if (typeof t === 'string' && t.trim()) convo.onText(t.trim().slice(0, 8000)); });
  on('stop', () => { convo.interrupt(); convo.rest(); });
  on('talking', (v) => { inTalk = !!v; updateOverlay(); });
  on('new-chat', () => convo.reset());
  on('playback-done', () => convo.onPlaybackDone());

  /* ---------- aparência ---------- */
  const backgroundFile = path.join(app.getPath('userData'), 'background.jpg');
  const backgroundUrl = () => {
    try { return `data:image/jpeg;base64,${fs.readFileSync(backgroundFile).toString('base64')}`; } catch { return null; }
  };
  function applyAppearance() {
    const a = mergeAppearance(config.data.appearance, {});
    win?.webContents.setZoomFactor(ZOOM[a.size]);
    sendOverlay({ colors: a }); sendCursor({ main: a.main });
  }
  handle('background', () => backgroundUrl());
  handle('pick-background', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters: [{ name: 'JPG, PNG', extensions: ['jpg', 'jpeg', 'png'] }] });
    if (r.canceled) return { canceled: true };
    let img = nativeImage.createFromPath(r.filePaths[0]);
    if (img.isEmpty()) return { error: true };
    const { width, height } = img.getSize();
    const scale = Math.min(1, 2560 / Math.max(width, height));
    if (scale < 1) img = img.resize({ width: Math.round(width * scale), height: Math.round(height * scale), quality: 'best' });
    fs.writeFileSync(backgroundFile, img.toJPEG(88));
    config.update({ appearance: { ...mergeAppearance(config.data.appearance, {}), image: true } });
    return { config: view(), url: backgroundUrl() };
  });
  handle('remove-background', () => {
    fs.rmSync(backgroundFile, { force: true });
    config.update({ appearance: { ...config.data.appearance, image: false } });
    return view();
  });
  handle('reset-appearance', () => {
    fs.rmSync(backgroundFile, { force: true });
    config.update({ appearance: { ...DEFAULT } });
    applyAppearance();
    return view();
  });

  /* ---------- indicador flutuante ---------- */
  let inTalk = false;
  // Aparece quando a janela principal não está à frente, para se saber sempre o que a app está a fazer.
  function updateOverlay() {
    if (!overlay || overlay.isDestroyed() || !win || win.isDestroyed()) return;
    const show = controlling || config.data.overlay && inTalk && (micOn || convo.busy) && (!win.isFocused() || win.isMinimized());
    if (show && !overlay.isVisible()) overlay.showInactive();
    else if (!show && overlay.isVisible()) overlay.hide();
  }
  async function createOverlay() {
    const W = 200, H = 200;
    const area = screen.getPrimaryDisplay().workArea;
    let pos = config.data.overlayPos;
    const visible = pos && screen.getAllDisplays().some(({ workArea: d }) => pos[0] >= d.x - 40 && pos[1] >= d.y - 40 && pos[0] + W <= d.x + d.width + 40 && pos[1] + H <= d.y + d.height + 40);
    if (!visible) pos = [area.x + area.width - W - 16, area.y + area.height - H - 16];
    overlay = new BrowserWindow({
      width: W, height: H, x: pos[0], y: pos[1], frame: false, transparent: true, resizable: false, maximizable: false, minimizable: false,
      skipTaskbar: true, focusable: false, alwaysOnTop: true, show: false, hasShadow: false, title: 'OpenSkydive',
      // Sessão própria, senão herdava o tamanho de texto da janela principal.
      webPreferences: { partition: 'overlay', preload: path.join(__dirname, 'overlay-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    overlay.setAlwaysOnTop(true, 'screen-saver');
    overlay.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    overlay.webContents.on('will-navigate', (e) => e.preventDefault());
    overlay.on('moved', () => config.update({ overlayPos: overlay.getPosition() }));
    await overlay.loadFile(OVERLAY);
    sendOverlay({ language: config.data.language, colors: mergeAppearance(config.data.appearance, {}), state: convo.state, mic: micOn });
    updateOverlay();
  }
  const onOverlay = (name, fn) => ipcMain.on(name, (e) => { if (overlay && e.sender === overlay.webContents) fn(); });
  onOverlay('overlay-stop', () => { convo.interrupt(); convo.rest(); });
  onOverlay('overlay-open', () => { if (win.isMinimized()) win.restore(); win.show(); win.focus(); });

  /* ---------- janela ---------- */
  Menu.setApplicationMenu(null);
  const isMic = (p, d) => p === 'media' && !(d?.mediaTypes || [d?.mediaType]).includes('video');
  session.defaultSession.setPermissionRequestHandler((wc, p, cb, d) => cb(isMic(p, d)));
  session.defaultSession.setPermissionCheckHandler((wc, p, o, d) => isMic(p, d));

  win = new BrowserWindow({
    width: 1000, height: Math.min(880, screen.getPrimaryDisplay().workAreaSize.height), minWidth: 420, minHeight: 600, show: false,
    backgroundColor: '#101a2c', title: 'OpenSkydive', icon: path.join(__dirname, '..', 'assets', 'icon.ico'),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  const ready = config.data.provider && config.isReady(config.data.provider);
  // Ao iniciar com o Windows fica minimizada, já à espera de ser chamada.
  win.once('ready-to-show', () => (startedHidden && ready ? win.minimize() : win.show()));
  shortcutOk = globalShortcut.register(SHORTCUT, () => send('toggle-mic'));
  for (const ev of ['focus', 'blur', 'minimize', 'restore', 'show']) win.on(ev, () => setImmediate(updateOverlay));
  win.on('closed', () => { for (const o of [overlay, numbersWin, cursorWin]) if (o && !o.isDestroyed()) o.destroy(); });
  await win.loadFile(UI);
  applyAppearance();
  await createOverlay();

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { globalShortcut.unregisterAll(); convo.interrupt(); helper.stop(); mcp.close(); browser.close(); controlHelper.stop(); preparing?.abort(); ollama.stop(); vad.kill(); stt?.kill(); });
}
