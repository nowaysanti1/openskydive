'use strict';
const { clipboard, app, BrowserWindow, ipcMain, safeStorage, session, shell, utilityProcess, globalShortcut, Menu, screen, dialog, nativeImage, systemPreferences, Notification } = require('electron');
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
const { Chats, toHistory } = require('./chats');
const { createPlugins, parsePlugin } = require('./plugins');
const { GROUPS, LEVELS } = require('./permissions');
const { LEVELS: MIC_LEVELS } = require('./vad');
const { mergeAppearance, DEFAULT, ZOOM } = require('./appearance');

const UI = path.join(__dirname, '..', 'ui', 'index.html');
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

app.setAppUserModelId('app.openskydive'); // para os avisos do Windows
if (process.env.OPENSKYDIVE_DATA) app.setPath('userData', process.env.OPENSKYDIVE_DATA);
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(start).catch((e) => { console.error(e); app.exit(1); });

let win, overlay;
app.on('second-instance', () => { if (win) { win.restore(); win.show(); win.focus(); } });

async function start() {
  const config = new Config(app.getPath('userData'), safeStorage);
  const memory = new Memory(app.getPath('userData'), safeStorage);
  const chats = new Chats(app.getPath('userData'), safeStorage);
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
  vad.postMessage({ type: 'level', level: config.data.micLevel });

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
    const { voice, provider, speed } = config.data;
    if (voice === 'auto' && cloud.speak[provider] && !warned.has('voicefallback')) {
      try { return { bytes: await cloud.speak[provider]({ ...creds(), text, lang, voice: config.data.cloudVoices[provider], signal }), rate: speed }; }
      catch (e) { if (signal.aborted) throw e; warnOnce('voicefallback', e.message); }
    }
    voices ||= await helper.call('voices');
    const pick = voices.find((v) => v.id === config.data.voiceNames[lang]) || voices.find((v) => v.lang === (lang === 'pt' ? 'pt-PT' : 'en-GB')) || voices.find((v) => v.lang.startsWith(lang));
    if (!pick) warnOnce(`novoice-${lang}`);
    const v = pick || voices[0];
    if (!v) return null;
    return { bytes: Buffer.from(await helper.call('tts', { text, voice: v.id, rate: Math.round(110 * speed) / 100 }), 'base64'), rate: 1 }; // já vem à velocidade certa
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
  const pluginsChanged = () => send('plugins', tools.plugins.view());
  // Um temporizador tocou: som, aviso do Windows e voz.
  const onTimer = (t, late) => {
    const pt = late ? `Enquanto estive fechado, passou a hora de: ${t.label || 'um temporizador'}.` : t.label ? `Está na hora: ${t.label}.` : 'O temporizador acabou.';
    const en = late ? `While I was closed, this came due: ${t.label || 'a timer'}.` : t.label ? `It's time: ${t.label}.` : 'The timer is done.';
    send('alarm');
    try { if (Notification.isSupported()) new Notification({ title: 'OpenSkydive', body: config.data.language === 'en' ? en : pt, silent: true }).show(); } catch {}
    convo.announce({ pt, en });
  };
  const tools = createTools({ controlDeps, helper, permissions: () => config.data.permissions,
    makePlugins: (deps) => createPlugins({ ...deps, dir: app.getPath('userData'), safeStorage, config, onTimer, changed: () => pluginsChanged(), chromeOk: () => browser.available }), openExternal: (u) => shell.openExternal(u), onAction: (a) => send('action', a), memory,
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
  const chatOf = new WeakMap(); // conversa em curso -> conversa guardada
  const record = ({ session, line }) => {
    if (!config.data.saveChats) return;
    let c = chatOf.get(session);
    if (!c) { if (line.kind !== 'user') return; chatOf.set(session, c = chats.create()); }
    try { chats.add(c, line); } catch (e) { return send('error', { code: 'chatsave', detail: e.message }); }
    send('chats', { current: convo.session === session ? c.id : null });
  };
  const convo = new Conversation({
    settings: () => ({ language: config.data.language, wake: wakePhrase(), name: memory.name, chat: creds() }),
    provider: () => providers[config.data.provider],
    tools, mcp: mcp.config, transcribe, synthesize, detectWake,
    emit: (type, data) => {
      if (type === 'record') return record(data);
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
  function setShortcut(keys) {
    if (shortcutOk) globalShortcut.unregister(config.data.shortcut);
    try { shortcutOk = globalShortcut.register(keys, () => send('talk-key')); } catch { shortcutOk = false; }
    return shortcutOk;
  }
  handle('shortcut', (keys) => {
    // Só com Ctrl ou Alt, ou uma tecla F, para não roubar teclas normais.
    if (typeof keys !== 'string' || !/^((Control|Alt|Shift)\+)*([A-Z0-9]|Space|F([1-9]|1\d|2[0-4]))$/.test(keys) || !/Control|Alt|(^|\+)F\d/.test(keys)) return { ok: false, code: 'badkeys' };
    const old = config.data.shortcut;
    if (!setShortcut(keys)) { setShortcut(old); return { ok: false, code: 'takenkeys' }; }
    config.update({ shortcut: keys });
    return { ok: true, config: view() };
  });
  handle('voices', async () => ({ windows: (voices ||= await helper.call('voices')).map(({ id, name, lang }) => ({ id, name, lang })), cloud: cloud.VOICES[config.data.provider] || [] }));
  handle('try-voice', (lang) => synthesize(lang === 'en' ? "Hi, this is how I sound." : 'Olá, é assim que eu falo.', lang === 'en' ? 'en' : 'pt', AbortSignal.timeout(20_000)));

  /* ---------- conversas guardadas ---------- */
  const EN = () => config.data.language === 'en';
  const ask = async (message, detail, yes) => (await dialog.showMessageBox(win, { type: 'warning', title: 'OpenSkydive', message, detail, buttons: [yes, EN() ? 'Cancel' : 'Cancelar'], defaultId: 1, cancelId: 1, noLink: true })).response === 0;
  const currentChat = () => (convo.session ? chatOf.get(convo.session)?.id || null : null);
  handle('chats', (query) => ({ list: chats.list(query || ''), current: currentChat() }));
  handle('chat-open', (id) => {
    const c = chats.get(id);
    if (!c) return null;
    const session = {};
    chatOf.set(session, c);
    convo.reset(toHistory(c), session);
    return { id, lines: c.lines };
  });
  handle('chat-remove', async (id) => {
    const c = chats.get(id);
    if (!c || !await ask(EN() ? `Delete “${c.title}”?` : `Apagar “${c.title}”?`, EN() ? 'This cannot be undone.' : 'Não dá para voltar atrás.', EN() ? 'Delete' : 'Apagar')) return false;
    const mine = currentChat() === id;
    chats.remove(id);
    if (mine) convo.reset();
    return { ok: true, mine };
  });
  handle('chats-clear', async () => {
    const n = chats.list().length;
    if (!n || !await ask(EN() ? `Delete all ${n} conversations?` : `Apagar todas as conversas (${n})?`, EN() ? 'This cannot be undone.' : 'Não dá para voltar atrás.', EN() ? 'Delete all' : 'Apagar tudo')) return false;
    chats.clear(); convo.reset();
    return true;
  });
  handle('chats-export', async () => {
    const r = await dialog.showSaveDialog(win, { defaultPath: `OpenSkydive ${new Date().toISOString().slice(0, 10)}.txt`, filters: [{ name: 'Texto', extensions: ['txt'] }] });
    if (r.canceled || !r.filePath) return { canceled: true };
    try { fs.writeFileSync(r.filePath, `\ufeff${chats.exportText(config.data.language)}`); return { ok: true, file: path.basename(r.filePath) }; } catch (e) { return { ok: false, detail: e.message }; }
  });

  /* ---------- plugins ---------- */
  const plugins = tools.plugins;
  handle('plugins', () => plugins.view());
  handle('plugin-toggle', async (id, value) => { await plugins.toggle(String(id), value === true); return plugins.view(); });
  handle('plugin-test', (id) => plugins.test(String(id), config.data.language));
  handle('plugin-ask', (id, v) => { plugins.setAsk(String(id), v); return plugins.view(); });
  handle('plugin-add', async (form) => {
    const p = parsePlugin(form || {});
    if (!p.ok) return p;
    const command = p.kind === 'command';
    const detail = EN()
      ? `${command ? 'This runs the following command on your PC, now and every time OpenSkydive opens:' : 'Your requests to this plugin are sent to this address:'}\n\n${p.target}\n\n${command ? 'It can read and change your files and use the internet. ' : ''}Only add plugins from people you trust. OpenSkydive cannot check what they do.`
      : `${command ? 'Isto corre o comando seguinte no teu PC, agora e sempre que o OpenSkydive abrir:' : 'Os pedidos a este plugin são enviados para este endereço:'}\n\n${p.target}\n\n${command ? 'Pode ler e mudar os teus ficheiros e usar a internet. ' : ''}Adiciona só plugins de quem confias. O OpenSkydive não consegue verificar o que eles fazem.`;
    if (!await ask(EN() ? `Add the plugin “${p.name}”?` : `Adicionar o plugin “${p.name}”?`, detail, EN() ? 'I trust it, add' : 'Confio, adicionar')) return { code: 'canceled' };
    const id = plugins.add(p);
    return { ok: true, id, result: await plugins.test(id, config.data.language), view: plugins.view() };
  });
  handle('plugin-remove', async (id) => {
    const m = config.data.mcp.find((x) => x.id === id);
    if (m && await ask(EN() ? `Remove the plugin “${m.name}”?` : `Tirar o plugin “${m.name}”?`, EN() ? 'OpenSkydive stops using it.' : 'O OpenSkydive deixa de o usar.', EN() ? 'Remove' : 'Tirar')) plugins.remove(id);
    return plugins.view();
  });
  handle('note-remove', async (id) => {
    const n = plugins.view().notes.find((x) => x.id === id);
    if (n && await ask(EN() ? 'Delete this note?' : 'Apagar esta nota?', n.text.slice(0, 300), EN() ? 'Delete' : 'Apagar')) plugins.removeNote(id);
    return plugins.view();
  });
  handle('timer-cancel', (id) => { plugins.cancelTimer(String(id)); return plugins.view(); });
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
    else if (action === 'add' && memory.add(fact) === null) return null;
    return memory.facts;
  });
  handle('init', () => ({ config: view(), vadReady, shortcut: shortcutOk, groups: Object.keys(GROUPS), claudeCode: !!providers.claudecode.findClaude() }));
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
      wakeMode: ['wake', 'always'], wakeWord: ['jarvis', 'skydive', 'openskydive', 'custom'], wakeLevel: ['low', 'normal', 'high'], overlay: [true, false], screenImage: [true, false], saveChats: [true, false], sidebar: [true, false], micLevel: Object.keys(MIC_LEVELS) };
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
      else if (k === 'speed' && v >= 0.7 && v <= 1.6) config.data.speed = Math.round(v * 20) / 20;
      else if (k === 'volume' && v >= 0 && v <= 100) config.data.volume = Math.round(v);
      else if (k === 'micId' && typeof v === 'string' && v.length < 200) config.data.micId = v;
      else if (k === 'voiceNames') { for (const l of ['pt', 'en']) if (v?.[l] === '' || voices?.some((x) => x.id === v?.[l])) config.data.voiceNames[l] = v[l]; }
      else if (k === 'cloudVoice' && cloud.VOICES[config.data.provider]?.includes(v)) config.data.cloudVoices[config.data.provider] = v;
      else if (k === 'permissions') { for (const [g, l] of Object.entries(v || {})) if (Object.hasOwn(GROUPS, g) && LEVELS.includes(l)) config.data.permissions[g] = l; }
      else if (k === 'wakeCustom') config.data.wakeCustom = cleanPhrase(v) || config.data.wakeCustom;
      else if (k === 'appearance') { config.data.appearance = mergeAppearance(config.data.appearance, v || {}); applyAppearance(); }
    }
    config.save();
    if ('micLevel' in patch) vad.postMessage({ type: 'level', level: config.data.micLevel });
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
  on('wake', () => { if (micOn) convo.wake(); });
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
  setShortcut(config.data.shortcut);
  for (const ev of ['focus', 'blur', 'minimize', 'restore', 'show']) win.on(ev, () => setImmediate(updateOverlay));
  win.on('closed', () => { for (const o of [overlay, numbersWin, cursorWin]) if (o && !o.isDestroyed()) o.destroy(); });
  await win.loadFile(UI);
  applyAppearance();
  await createOverlay();
  tools.plugins.start();

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { globalShortcut.unregisterAll(); convo.interrupt(); plugins.stop(); helper.stop(); mcp.close(); browser.close(); controlHelper.stop(); preparing?.abort(); ollama.stop(); vad.kill(); stt?.kill(); });
}
