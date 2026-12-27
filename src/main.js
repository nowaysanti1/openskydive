'use strict';
const { clipboard, app, BrowserWindow, ipcMain, safeStorage, desktopCapturer, powerMonitor, session, shell, utilityProcess, globalShortcut, Menu, screen, dialog, nativeImage, systemPreferences, Notification, net } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { Config } = require('./config');
const { CallWatch, APPS, EXE } = require('./calls');
const { WinHelper } = require('./winhelper');
const { createTools } = require('./tools');
const { startMcp } = require('./mcp');
const { Conversation } = require('./conversation');
const cloud = require('./cloudspeech');
const ollama = require('./providers/ollama');
const { localPrompt, chatLocal } = require('./providers/openskydive');
const { createBackup } = require('./backup');
const { spoken } = require('./trouble');
const { Memory } = require('./memory');
const vision = require('./vision');
const { assess, GB } = require('./pccheck');
const { providers, ownersOf } = require('./providers');
const { activePhrase, cleanPhrase } = require('./wake');
const { Chats, toHistory } = require('./chats');
const { createPlugins, parsePlugin } = require('./plugins');
const { GROUPS, LEVELS } = require('./permissions');
const { LEVELS: MIC_LEVELS, NEAR, VOICE, loudness } = require('./vad');
const { mergeAppearance, DEFAULT, ZOOM } = require('./appearance');
const { partyAt, withParty, partyGreeting, feastAnswer, dayOf } = require('../ui/season');
const { sayName } = require('./identity');
const { slash } = require('./slash');
const { statusOrder } = require('./pcstatus');
const { Admin, THEMES, REPO } = require('./admin');
const { writeAtomic } = require('./atomic'), { forgetIn } = require('./saves'), { openProfile, own } = require('./profile'), { Store } = require('./plugins/store'), { gate: loginGate, copySecret } = require('./login'), { accountActions } = require('./account'), { SignIn } = require('./signin'), { writeTimes } = require('./alarms');
const { Updates } = require('./updates');
const { diagnostics, friendly } = require('./diagnostics');
const { spawn } = require('node:child_process'), VERSION = require('../package.json').version;
const { KnownVoices, Gate } = require('./known');
const { createReader } = require('./reader'), { readPdf } = require('./pdf'), { plainChat, roomFor, summarize } = require('./summary');
const { Translator, translatorOrder, translateOnce } = require('./translator');
const { Gaming, measure, gamingOrder, heavyApps } = require('./gaming');
const { runCommands, answer } = require('./commands');
const { dueText } = require('./plugins/reminders');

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

let win, overlay, loginWin;
app.on('second-instance', () => { const w = win || loginWin; if (w && !w.isDestroyed()) { w.restore(); w.show(); w.focus(); } });

async function start() {
  // Um erro que ninguém apanhou não pode deixar a app presa atrás de uma janela do Windows: mostra-se na conversa e continua.
  for (const n of ['uncaughtException', 'unhandledRejection']) process.on(n, (err) => { console.error(n, err); try { send('error', { code: 'other', detail: String(err?.message || err) }); } catch {} });
  // Até entrar numa conta não existe mais nada da app: nem microfone, nem atalhos, nem conversas, nem ligações à internet.
  const root = app.getPath('userData');
  let lang = /^pt/i.test(app.getLocale()) ? 'pt' : 'en'; try { const l = JSON.parse(fs.readFileSync(path.join(root, 'config.json'), 'utf8')).language; if (['pt', 'en'].includes(l)) lang = l; } catch {}
  app.on('window-all-closed', () => {}); // entre a janela de entrada e a principal não há nenhuma aberta, e a app não pode fechar por isso
  let profile;
  try { profile = await openProfile({ root, safe: safeStorage, version: VERSION, trash: (d) => shell.trashItem(path.resolve(d)), gate: (accounts) => loginGate(accounts, { root, safe: safeStorage, lang, hidden: startedHidden, shown: (w) => { loginWin = w; } }) }); }
  catch (e) {
    const pt = lang === 'pt', newer = e.code === 'newer';
    await dialog.showMessageBox({ type: 'error', title: 'OpenSkydive', noLink: true, buttons: ['OK'], message: newer ? (pt ? 'Estes dados são de uma versão mais recente.' : 'This data is from a newer version.') : (pt ? 'Não consegui abrir os teus dados.' : "I couldn't open your data."), detail: newer ? (pt ? 'Instala outra vez a versão mais recente do OpenSkydive. Não mudei nada.' : 'Install the latest version of OpenSkydive again. Nothing was changed.') : (pt ? 'Ficou tudo como estava. Vê se o disco tem espaço e abre a app outra vez.' : 'Everything is as it was. Check that the disk has free space and open the app again.') });
    app.exit(1); return;
  }
  if (!profile) { app.exit(0); return; } // fechou a janela de entrada
  const config = new Config(profile.dir, profile.safe);
  const memory = new Memory(profile.dir, profile.safe);
  const chats = new Chats(profile.dir, profile.safe);
  // Modo deus: só escolhe temas. Sem entrar com o GitHub não usa a internet.
  const admin = new Admin({ dir: app.getPath('userData'), safeStorage, open: (u) => shell.openExternal(u), copy: (s) => clipboard.writeText(s), changed: () => { refreshParty(); send('god', godView()); } });
  const godView = () => ({ ...admin.view(), theme: config.data.godTheme });
  const party = () => partyAt(new Date(), config.data, admin.active ? config.data.godTheme : 'auto');
  const look = () => withParty(mergeAppearance(config.data.appearance, {}), party()); // o que se vê; o que está guardado não muda
  const view = () => ({ ...config.view(), userName: memory.name, userSay: memory.say, party: party() });
  const helper = new WinHelper('winhelper.ps1', (m) => { if (m.event === 'audio') { if (m.error) send('notice', { code: 'callsfail' }); else watch.feed(m.list); } });
  const trouble = []; // só o código e a hora de cada erro, para o diagnóstico
  const send = (type, data) => {
    if (type === 'error') { const code = !data.code || data.code === 'other' ? friendly(data.detail) || 'other' : data.code; data = { ...data, code }; trouble.push({ code, at: Date.now() }); if (trouble.length > 30) trouble.shift(); }
    if (win && !win.isDestroyed()) win.webContents.send('event', { type, data });
  };
  const sendOverlay = (data) => { if (overlay && !overlay.isDestroyed()) overlay.webContents.send('overlay', data); };

  /* ---------- voz ---------- */
  const worker = (role, arg) => {
    const w = utilityProcess.fork(path.join(__dirname, 'speech-worker.js'), [role, arg], { serviceName: `OpenSkydive ${role}`, stdio: 'inherit' });
    return w;
  };
  let vad = null, vadReady = false, vadFalls = 0, closing = false, knownOn = () => false, gameShut = () => false;
  function startVad() {
    vadReady = false;
    const w = vad = worker('vad', path.join(__dirname, '..', 'assets', 'silero_vad_v5.onnx').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'));
    w.on('message', (m) => { if (vad === w) fromVad(m); });
    w.on('exit', () => { // se o processo cair, volta a arrancar em vez de ficar surdo
      if (closing || vad !== w) return;
      if (++vadFalls > 3) { vadReady = false; send('error', { code: 'vad' }); } else startVad();
    });
    tuneVad();
  }
  // Ruído "Forte": só depois de conhecer o volume da voz da pessoa neste microfone.
  const myVoice = () => (config.data.noise === 'strong' && config.data.micVoice[config.data.micId || 'default']) || 0;
  const tuneVad = () => vad.postMessage({ type: 'level', level: config.data.micLevel, near: myVoice() ? NEAR : 0, sample: knownOn() });
  const saveVoice = (level) => { config.data.micVoice[config.data.micId || 'default'] = level; config.save(); tuneVad(); };
  const measures = new Map(); let measureId = 0;

  /* ---------- vozes conhecidas ---------- */
  // Só ocupa memória enquanto é precisa: a aprender, a testar ou com "Só vozes conhecidas" ligado.
  let voicer = null, voiceId = 0, voiceError = false; const prints = new Map();
  function printVoice(pcm) {
    if (!voicer) {
      const w = voicer = worker('voice', path.join(__dirname, '..', 'assets', 'voice_resnet34.onnx').replace(/app\.asar([\\/])/, 'app.asar.unpacked$1'));
      w.on('message', (m) => { const p = prints.get(m.id); prints.delete(m.id); m.error ? p?.reject(new Error(m.error)) : p?.resolve(m.value); });
      w.on('exit', () => { if (voicer === w) voicer = null; for (const p of prints.values()) p.reject(new Error('voice')); prints.clear(); });
    }
    const id = ++voiceId;
    return new Promise((resolve, reject) => { prints.set(id, { resolve, reject }); voicer.postMessage({ id, pcm }); });
  }
  const known = new KnownVoices({ dir: profile.dir, safeStorage: profile.safe, print: printVoice, wake: () => wakePhrase(), changed: () => { settleVoices(); send('known', knownView()); } });
  knownOn = () => config.data.knownOnly && known.people.length > 0;
  const knownView = () => ({ ...known.view(), only: knownOn() });
  function settleVoices() {
    if (config.data.knownOnly && !known.people.length) config.update({ knownOnly: false });
    tuneVad();
    if ((knownOn() && !gameShut()) || known.learning) { if (!voicer) printVoice(new Float32Array(16000).fill(0)).catch(() => {}); } else if (voicer) { voicer.kill(); voicer = null; }
  }
  const gate = new Gate({ active: () => knownOn() && !gameShut() && !translator.on, /* o tradutor ouve toda a gente; com o microfone só pelo atalho, quem fala é quem carregou */ who: (pcm, done) => known.who(pcm, done), forward: (m) => toConvo(m), stranger: () => { send('stranger'); },
    failed: (e) => { if (!voiceError) { voiceError = true; send('error', { code: 'known', detail: e.message }); } } });

  let stt = null, sttId = 0;
  const sttPending = new Map();
  const sttSizes = new Set(); let sttIdle = null;
  function localStt(pcm, { lang = null, near = null, phrase = null, size = config.data.localSize, signal = null } = {}) {
    if (gaming.on) { // num jogo usa só o modelo pequeno, e larga-o quando deixa de ser preciso
      size = 'fast'; clearTimeout(sttIdle);
      if (gameShut()) sttIdle = setTimeout(() => { if (gaming.on && !sttPending.size) dropStt(); }, 60_000);
    }
    sttSizes.add(size);
    if (!stt) {
      const w = worker('stt', path.join(app.getPath('userData'), 'models'));
      stt = w;
      w.on('message', (m) => {
        if (m.type === 'progress') return send('download', { pct: m.pct, size: m.size });
        const p = sttPending.get(m.id);
        sttPending.delete(m.id);
        m.error ? p?.reject(Object.assign(new Error(m.error), { code: 'localstt' })) : p?.resolve(m.value);
      });
      w.on('exit', () => {
        if (stt !== w) return;
        stt = null; sttSizes.clear();
        for (const p of sttPending.values()) p.reject(Object.assign(new Error('worker'), { code: 'localstt' }));
        sttPending.clear();
      });
    }
    return new Promise((resolve, reject) => {
      const id = ++sttId;
      sttPending.set(id, { resolve, reject });
      stt.postMessage({ id, pcm, lang, near, phrase, size });
      signal?.addEventListener('abort', () => { if (sttPending.has(id)) stt?.postMessage({ drop: id }); }, { once: true });
    });
  }

  // Larga a memória do reconhecimento. Quem estava à espera fica sem resposta, mas sem erro.
  function dropStt() { const w = stt; stt = null; sttSizes.clear(); for (const p of sttPending.values()) p.resolve({ text: '' }); sttPending.clear(); w?.kill(); }

  // A OpenSkydive AI pela internet ouve com o Whisper do Groq; no modo local nada sai do PC.
  const speechProvider = () => (config.data.provider !== 'openskydive' ? config.data.provider : config.data.skydive.engine === 'groq' ? 'groq' : null);
  const usesCloudHearing = () => config.data.hearing === 'auto' && !!cloud.transcribe[speechProvider()];
  const creds = () => {
    const p = config.data.provider;
    const own = p === 'openskydive' ? { skydive: config.data.skydive, memory: memory.facts, memoryTools: tools.memoryDefinitions } : {};
    return { key: config.key(p), model: config.data.models[p === 'openskydive' ? 'groq' : p], ...own };
  };

  /* ---------- quando a IA escolhida falha ---------- */
  const online = () => net.isOnline();
  const localReady = () => { const s = config.data.skydive; return !!s.tested[s.model] && ollama.isInstalled(s.model) && !!ollama.findExe(); };
  const isLocalAi = () => config.data.provider === 'openskydive' && config.data.skydive.engine === 'local';
  const backup = createBackup({ backup: () => ({ on: config.data.fallback, ready: localReady() }), online, working: () => tools.working,
    local: (o) => chatLocal({ ...o, memory: memory.facts, model: config.data.skydive.model }) });

  const warned = new Set();
  const warnOnce = (code, detail) => { if (!warned.has(code)) { warned.add(code); send('notice', { code, detail }); } };

  async function transcribe(pcm, lang, signal, near = null) {
    if (usesCloudHearing() && online()) {
      try { return await cloud.transcribe[speechProvider()]({ ...creds(), pcm, lang, signal, hint: wakePhrase() }); }
      catch (e) { if (signal.aborted) throw e; warnOnce('hearingfallback', e.message); }
    }
    return localStt(pcm, { lang, near });
  }
  // Neste PC pode-se ir adiantando. Pela internet não: gastava pedidos com frases por acabar.
  const hearAhead = async (pcm, lang, signal, near = null) => (usesCloudHearing() ? null : localStt(pcm, { lang, near, signal }));
  const wakePhrase = () => activePhrase(config.data);
  // Sempre neste PC: antes de seres reconhecido, nenhum som sai daqui.
  const detectWake = async (pcm, phrase) => {
    const score = await localStt(pcm, { phrase, size: 'fast' });
    return score >= WAKE_LIMIT[config.data.wakeLevel];
  };

  let voices = null, voiceBack = 0; // se a voz da internet falhar, volta a tentar passado um bocado
  async function synthesize(text, lang, signal) {
    text = sayName(text, memory.name, memory.say);
    const { voice, provider, speed } = config.data;
    if (voice === 'auto' && cloud.speak[provider] && Date.now() > voiceBack && online()) {
      try { return { bytes: await cloud.speak[provider]({ ...creds(), text, lang, voice: config.data.cloudVoices[provider], signal }), rate: speed }; }
      catch (e) { if (signal.aborted) throw e; voiceBack = Date.now() + 120_000; warnOnce('voicefallback', e.message); }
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
      sendCursor({ main: look().main, thinking: convo.state === 'thinking' });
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
    pointer: () => config.data.pointer,
    ui: {
      cursor: moveCursor,
      toScreen: (p) => screen.dipToScreenPoint({ x: Math.round(p.x), y: Math.round(p.y) }), fromScreen: (p) => screen.screenToDipPoint(p),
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
  let timesKept = ''; // para os alarmes tocarem com a página de entrada à frente, fica ao lado só a hora deles
  const keepTimes = () => { if (!profile.id || !tools?.plugins) return; const { timers, reminders } = tools.plugins.clocks(), now = JSON.stringify([timers, reminders]); if (now === timesKept) return; try { writeTimes(profile.dir, profile.outer, timers, reminders); timesKept = now; } catch (err) { console.error('alarms', err.code || 'other'); } };
  const pluginsChanged = () => { keepTimes(); send('plugins', tools.plugins.view()); };
  // Um temporizador tocou: som, aviso do Windows e voz.
  const onTimer = (t, late) => {
    const pt = late ? `Enquanto estive fechado, passou a hora de: ${t.label || 'um temporizador'}.` : t.label ? `Está na hora: ${t.label}.` : 'O temporizador acabou.';
    const en = late ? `While I was closed, this came due: ${t.label || 'a timer'}.` : t.label ? `It's time: ${t.label}.` : 'The timer is done.';
    if (!quiet) send('alarm');
    try { if (Notification.isSupported()) new Notification({ title: 'OpenSkydive', body: config.data.language === 'en' ? en : pt, silent: true }).show(); } catch {}
    convo.announce({ pt, en });
  };
  // Um lembrete ou alarme: durante uma chamada ou pausa só avisa por escrito.
  const onReminder = (r, late) => {
    const texts = dueText(r, late);
    if (!quiet) send('alarm', { ring: r.alarm && !late });
    try { if (Notification.isSupported()) new Notification({ title: 'OpenSkydive', body: texts[config.data.language === 'en' ? 'en' : 'pt'], silent: true }).show(); } catch {}
    convo.announce(texts);
  };
  // A captura fica só no PC: não é mostrada a nenhuma IA.
  const shot = async () => {
    const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()), size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
    const all = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
    const png = (all.find((s) => s.display_id === String(d.id)) || all[0])?.thumbnail.toPNG();
    if (!png?.length) throw new Error('screenshot');
    const dir = path.join(app.getPath('pictures'), 'OpenSkydive'), n = new Date(), two = (v) => String(v).padStart(2, '0');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `Captura ${dayOf(n)} ${two(n.getHours())}.${two(n.getMinutes())}.${two(n.getSeconds())}.png`);
    fs.writeFileSync(file, png);
    return file;
  };
  const AI_NAME = { groq: 'Groq', openskydive: 'Groq', claude: 'Claude', claudecode: 'Claude', gemini: 'Gemini', grok: 'Grok', openai: 'OpenAI' };
  const HOME = { desktop: 'desktop', documents: 'documents', downloads: 'downloads', pictures: 'pictures', music: 'music', videos: 'videos' };
  const fileDeps = {
    folders: () => Object.fromEntries(Object.entries(HOME).map(([k, n]) => { try { return [k, app.getPath(n)]; } catch { return [k, null]; } })), extra: () => config.data.fileFolders,
    openPath: (p) => shell.openPath(p), reveal: (p) => shell.showItemInFolder(p), trash: (p) => shell.trashItem(p), read: createReader({ pdf: readPdf }),
    ask: (m, d, y) => { const k = EN() ? 'en' : 'pt'; if (win.isMinimized()) win.restore(); win.show(); return ask(m[k], d[k], y[k]); }, show: (v) => send('files', v),
    cloud: () => (isLocalAi() ? null : AI_NAME[config.data.provider] || config.data.provider),
    summarize: (o) => { const id = config.data.provider, c = creds(); return summarize({ ...o, room: roomFor(id, c), stream: (x) => plainChat(id, providers[id], c, x) }).then((r) => ({ ...r, by: isLocalAi() ? 'local' : id })); },
  };
  const tools = createTools({ controlDeps, shot, fileDeps, translator: { set: (on) => setTranslator(on) }, language: () => (config.data.language === 'auto' ? convo?.lastLang || 'pt' : config.data.language), gaming: { get on() { return gaming.on; }, set: (on) => setGaming(on) }, failed: (e) => send('error', { code: 'other', detail: e.message }), helper, permissions: () => config.data.permissions,
    makePlugins: (deps) => createPlugins({ ...deps, dir: profile.dir, safeStorage: profile.safe, config, onTimer, onReminder, changed: () => pluginsChanged(), chromeOk: () => browser.available }), openExternal: (u) => shell.openExternal(u), onAction: (a) => send('action', a), memory,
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
  /* ---------- silêncio: chamadas e pausas ---------- */
  let quiet = null, ignored = null; // ignored: a chamada em que a pessoa carregou em "Ouvir na mesma"
  const pausing = () => config.data.pauseUntil === -1 || config.data.pauseUntil > Date.now();
  const watch = new CallWatch({ settings: () => ({ on: config.data.callQuiet, apps: config.data.callApps, extra: config.data.callExtra }), changed: () => applyQuiet() });
  function applyQuiet() {
    const c = watch.current;
    if (c?.id !== ignored) ignored = null;
    const next = pausing() ? { why: 'pause', until: config.data.pauseUntil } : c && !ignored ? { why: c.kind, id: c.id, name: c.name } : null;
    if (JSON.stringify(next) === JSON.stringify(quiet)) return;
    const flip = !quiet !== !next;
    quiet = next;
    if (flip) vad.postMessage({ type: 'reset' });
    if (flip && quiet) convo.hush();
    send('quiet', quiet); sendOverlay({ quiet }); updateOverlay();
  }
  function resume() {
    if (config.data.pauseUntil) config.update({ pauseUntil: 0 });
    ignored = watch.current?.id || null;
    applyQuiet();
  }
  let watched = null, tries = 0;
  function watchCalls() {
    const on = config.data.callQuiet;
    if (!on) watch.feed('');
    if (!on && !watched) return;
    helper.call('calls', { on, self: process.pid }).catch(() => { if (++tries === 3) send('notice', { code: 'callsfail' }); });
    watched = on ? helper.proc : null;
  }
  /* ---------- festas ---------- */
  let shownParty = JSON.stringify(party()), warm = false;
  function refreshParty() { const p = JSON.stringify(party()); if (p !== shownParty) { shownParty = p; applyAppearance(); send('config', view()); } }
  function seasonTick() {
    admin.tick(); refreshParty(); // passou a meia-noite, ou o PC acordou noutro dia
    const now = new Date(), p = party();
    // Uma vez por dia, a horas decentes, e só quando não interrompe ninguém.
    const g = p && now.getHours() >= 8 && config.data.seasonGreeted !== dayOf(now) && partyGreeting(now, memory.name);
    if (!g || !warm || !inTalk || gaming.on || quiet || convo.busy || convo.talking || (wakePhrase() && convo.awake)) return;
    config.update({ seasonGreeted: dayOf(now) });
    if (config.data.seasonSounds && micOn && config.data.volume > 0) convo.announce(g); else send('announce', g[config.data.language === 'en' ? 'en' : 'pt']);
  }
  const quietClock = setInterval(() => {
    watch.tick(); seasonTick();
    if (quiet?.why === 'pause') applyQuiet();
    if (watched && helper.proc !== watched && tries < 3) { watch.feed(''); watchCalls(); } // o ajudante parou e voltou
  }, 500);

  /* ---------- Modo tradutor ---------- */
  const aiStream = (x) => { const id = config.data.provider; return plainChat(id, providers[id], creds(), x); };
  const translator = new Translator({ stream: aiStream, changed: () => { gate.reset(); vad.postMessage({ type: 'guard', on: false }); send('translator', translatorView()); } });
  const translatorView = () => ({ on: translator.on, cloud: isLocalAi() ? null : AI_NAME[config.data.provider] || config.data.provider });
  const setTranslator = (on) => {
    if (on && gaming.on) return { error: true, code: 'gaming', text: 'Refused: gaming mode is on. Tell the user to leave it first.', say: { pt: 'Sai primeiro do modo gaming.', en: 'Leave gaming mode first.' } };
    if (!translator.set(on)) return { text: on ? 'Translator mode was already on.' : 'Translator mode was not on.', say: on ? { pt: 'O modo tradutor já está ligado.', en: 'Translator mode is already on.' } : { pt: 'O modo tradutor não está ligado.', en: 'Translator mode is not on.' } };
    return { text: on ? 'Translator mode is on. From now on the app only translates.' : 'Translator mode is off.', say: on ? { pt: 'Modo tradutor ligado. Falem à vontade, em português ou em inglês.', en: 'Translator mode is on. Speak freely, in Portuguese or English.' } : { pt: 'Modo tradutor desligado.', en: 'Translator mode is off.' } };
  };
  // Esquecido ligado, continuava a ouvir e a enviar tudo: ao fim de dez minutos sem ninguém falar, desliga-se.
  const translatorClock = setInterval(() => { if (translator.on && !convo.busy && !convo.talking && Date.now() - translator.used > 600_000) { translator.set(false); convo.announce({ pt: 'Desliguei o modo tradutor, porque há dez minutos que ninguém fala.', en: 'I turned off translator mode, because nobody has spoken for ten minutes.' }); } }, 15_000);

  /* ---------- Modo Gaming ---------- */
  const gaming = new Gaming({
    auto: () => config.data.gameAuto,
    front: () => helper.call('game', { what: 'front' }), known: () => helper.call('game', { what: 'known' }),
    usage: async () => { const m = await measure(() => helper.call('game', { what: 'mine', root: process.pid }), () => new Promise((r) => setTimeout(r, 2500))); return { ...m, memory: m.memory + await ollama.usedMemory() }; },
    idle: async () => { for (let i = 0; i < 80 && (convo.busy || convo.talking || known.learning || preparing); i++) await new Promise((r) => setTimeout(r, 250)); },
    changed: () => { gate.reset(); if (!gaming.on) clearTimeout(sttIdle); send('game', gameView()); updateOverlay(); settleVoices(); },
    free: async () => {
      const sizes = [...sttSizes], kept = [];
      if (gameShut() || !wakePhrase()) dropStt();
      else if (sizes.includes('accurate')) { dropStt(); localStt(null, { size: 'fast' }).catch(() => {}); } // ainda precisa de ouvir a frase de ativação
      ollama.keep('20s'); const models = await ollama.release();
      const tabs = await browser.pack().catch(() => null); if (tabs === false) kept.push('chrome');
      for (const x of [numbersWin, cursorWin]) if (x && !x.isDestroyed()) x.destroy();
      return { kept, back: async () => {
        ollama.keep('15m');
        for (const size of sizes) await localStt(null, { size }).catch(() => {});
        for (const m of models) if (isLocalAi() || config.data.fallback) await ollama.warm(m, localPrompt(config.data.language, memory.facts, memory.name)).catch(() => {});
        for (const u of tabs || []) await browser.openUrl(u).catch(() => {});
      } };
    } });
  gameShut = () => gaming.on && config.data.gameListen === 'shortcut'; // o microfone fica fechado: só ouve pelo atalho ou pelo botão
  const gameView = () => ({ ...gaming.view(), shut: gameShut(), auto: config.data.gameAuto, listen: config.data.gameListen, shortcut: shortcutOk });
  const setGaming = async (on) => {
    if (on === gaming.on) return { text: on ? 'Gaming mode was already on.' : 'Gaming mode was not on.', say: on ? { pt: 'O modo gaming já está ligado.', en: 'Gaming mode is already on.' } : { pt: 'O modo gaming não está ligado.', en: 'Gaming mode is not on.' } };
    if (on) { translator.set(false); gaming.enter(); } else gaming.leave();
    const keys = config.data.shortcut.replace('Control', 'Ctrl').replace('Space', EN() ? 'Space' : 'Espaço').replace(/\+/g, ' '), how = !on || !gameShut() ? ['', ''] : shortcutOk ? [` Para me chamares, carrega em ${keys}.`, ` To call me, press ${keys}.`] : [' Para me chamares, usa o botão do microfone.', ' To call me, use the microphone button.'];
    return { text: on ? `Gaming mode is on.${how[1]}` : 'Gaming mode is off; everything is back as it was.', say: on ? { pt: `Modo gaming ligado. Bom jogo!${how[0]}`, en: `Gaming mode is on. Have fun!${how[1]}` } : { pt: 'Modo gaming desligado. Está tudo como estava.', en: 'Gaming mode is off. Everything is back as it was.' } };
  };
  const gameClock = setInterval(() => { gaming.tick(); }, 4000);

  const convo = new Conversation({
    settings: () => ({ language: config.data.language, pointer: config.data.pointer, short: gaming.on, wake: wakePhrase() || (gameShut() ? 'Hey OpenSkydive' : null), name: memory.name, chat: creds() }),
    provider: () => { const id = config.data.provider, p = providers[id], here = isLocalAi(); return { chat: (o) => backup.chat(id, p, here, o) }; },
    explain: (e) => spoken(!e.code || e.code === 'other' ? { code: friendly(e.message) || 'other' } : e, config.data.provider, online()),
    interpreter: { get on() { return translator.on; }, order: translatorOrder, translate: (t, o) => translator.translate(t, o) },
    quick: async (text, runTool, lang, signal) => {
      const day = feastAnswer(text, new Date());
      if (day) return day;
      const s = text.startsWith('/') ? slash(text, { pluginOn: (p) => tools.plugins.on(p), files: (x) => tools.files.order(x, true) }) : null, status = !s && (statusOrder(text) || gamingOrder(text) || translatorOrder(text) || tools.files.order(text)), commands = s ? s.commands : answer(text) || (status ? [status] : null); // o estado do PC mede-se e explica-se aqui: os nomes dos programas não vão para a IA
      const once = s?.translate ? { text: s.translate, to: null } : !s && translateOnce(text);
      if (once) { const r = await translator.translate(once.text, { to: once.to, signal }); return { pt: r.out, en: r.out, lang: r.to, by: isLocalAi() ? 'local' : config.data.provider }; }
      if (s?.show) return { ...s.show, silent: true };
      if (!commands) return null;
      const info = {}, said = await runCommands(commands, runTool, lang, info);
      return { pt: said, en: said, by: info.by, ...(s?.also ? { silent: true, pt: `${said}\n${s.also.pt}`, en: `${said}\n${s.also.en}` } : {}) };
    },
    tools, mcp: mcp.config, transcribe, detectWake, hearAhead,
    synthesize: async (...a) => { const audio = quiet ? null : await synthesize(...a); return quiet ? null : audio; }, // em silêncio responde só por escrito
    emit: (type, data) => {
      if (type === 'record') return record(data);
      if (type === 'state') { vad.postMessage({ type: 'guard', on: data === 'speaking' }); sendOverlay({ state: data }); sendCursor({ thinking: data === 'thinking' }); updateOverlay(); }
      send(type, data);
    },
  });

  function fromVad(m) {
    if (m.type === 'ready') { vadReady = true; send('vad-ready'); return; }
    if (m.type === 'error') { send('error', { code: 'vad', detail: m.error }); return; }
    if (m.type === 'measured') { measures.get(m.id)?.(m.value); measures.delete(m.id); return; }
    if (known.learning) { if (m.type === 'end') known.heard(m.pcm); return; }
    if (!micOn || quiet || hold) return;
    gate.feed(m);
  }
  function toConvo(m) {
    if (!micOn || quiet || hold) return;
    if (m.type === 'start') convo.onSpeechStart();
    else if (m.type === 'early') convo.onEarly(m.pcm);
    else if (m.type === 'pause') convo.onPause(m.pcm);
    else if (m.type === 'end') convo.onUtterance(m.pcm, m.calm);
  }
  startVad();
  settleVoices();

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
  handle('try-voice', (lang, name) => synthesize(name && memory.name ? `${lang === 'en' ? 'Hello' : 'Olá'}, ${memory.name}!` : lang === 'en' ? "Hi, this is how I sound." : 'Olá, é assim que eu falo.', lang === 'en' ? 'en' : 'pt', AbortSignal.timeout(20_000)));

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
  handle('user-name', (value) => (typeof value === 'string' && memory.setName(value, true) === null ? null : view()));
  handle('user-say', (value) => { memory.setSay(String(value || '')); return view(); });
  // Festa ou aspeto normal: a escolha dura até ao fim desta festa.
  handle('party', (on) => { const p = party(); if (p) { config.update({ seasonOff: on ? '' : p.key }); shownParty = JSON.stringify(party()); applyAppearance(); } return view(); });
  handle('god', async (action, v) => {
    if (action === 'sign-in') return { ...await admin.signIn(), theme: config.data.godTheme };
    if (action === 'open') admin.openGithub();
    else if (action === 'cancel') admin.cancel();
    else if (action === 'sign-out') { config.update({ godTheme: 'auto' }); admin.signOut(); }
    else if (action === 'check') await admin.check();
    else if (action === 'theme') { if (admin.active && THEMES.includes(v)) { config.update({ godTheme: v, seasonOff: '' }); refreshParty(); } }
    else if (action === 'find') return admin.find(v);
    else if (action === 'prepare') return admin.prepare(v && typeof v === 'object' ? v : {});
    return godView();
  });
  handle('memory', (action, fact) => {
    if (action === 'clear') { memory.clear(); send('config', view()); }
    else if (action === 'remove') memory.forget(String(fact));
    else if (action === 'add' && memory.add(fact) === null) return null;
    return memory.facts;
  });
  /* ---------- versões novas e diagnóstico ---------- */
  const updates = new Updates({ version: VERSION, dir: app.getPath('userData'), repo: REPO, last: () => config.data.updateChecked, setLast: (v) => config.update({ updateChecked: v }), changed: (v) => send('update', v) });
  const lookForUpdates = () => { if (config.data.updates && !gaming.on && !quiet && updates.due && online()) updates.check(); };
  const updateClock = process.env.OPENSKYDIVE_DATA ? null : setInterval(lookForUpdates, 10 * 60_000);
  handle('update', async (action) => {
    if (action === 'check') return updates.check();
    if (action === 'get') { updates.download(); return updates.view(); }
    if (action === 'cancel') updates.cancel();
    if (action === 'install') {
      if (!app.isPackaged) return { ...updates.view(), code: 'dev' };
      const file = await updates.file();
      if (file) { spawn(file, ['--updated'], { detached: true, stdio: 'ignore' }).unref(); setTimeout(() => app.quit(), 300); }
    }
    return updates.view();
  });
  handle('diagnostics', () => {
    const text = diagnostics({ version: VERSION, windows: os.release(), ram: os.totalmem(), free: os.freemem(), cores: os.cpus().length, config: config.data, ready: { provider: !!config.data.provider && config.isReady(config.data.provider), local: localReady() }, online: online(), errors: trouble, voices: voices?.length || 0, state: { mic: micOn, gaming: gaming.on, translator: translator.on, quiet: !!quiet } });
    clipboard.writeText(text); return text;
  });
  handle('init', () => ({ update: updates.view(), config: view(), localReady: localReady(), can: { speak: Object.keys(cloud.speak), hear: Object.keys(cloud.transcribe), see: Object.keys(providers).filter((p) => vision.canSee(p === 'openskydive' ? 'groq' : p)) }, seen: win.isVisible() && !win.isMinimized(), vadReady, quiet, game: gameView(), translator: translatorView(), shortcut: shortcutOk, groups: Object.keys(GROUPS), claudeCode: !!providers.claudecode.findClaude() }));
  handle('test-key', async (provider, key) => {
    if (!Object.hasOwn(providers, provider)) throw new Error('provider');
    const k = String(key || '').trim() || config.key(provider);
    const owners = ownersOf(k);
    if (owners && !owners.includes(provider)) return { ok: false, code: 'wrongservice', detail: owners[0] };
    if (!k && provider !== 'claudecode') return { ok: false, code: 'empty' };
    try {
      const r = await providers[provider].test(k);
      config.accept(provider, k, r);
      warned.clear(); backup.clear(); voiceBack = 0;
      return { ok: true, config: view() };
    } catch (e) { return { ok: false, code: e.code || 'other', detail: e.message }; }
  });
  handle('translator', async (action, v) => {
    if (action === 'set') { const r = setTranslator(v === true); if (r.error) return r.say[EN() ? 'en' : 'pt']; if (v === true && !convo.busy) convo.tell(r.say[EN() ? 'en' : 'pt'], EN() ? 'en' : 'pt').catch(() => {}); if (v !== true) { convo.interrupt(); convo.rest(); } return ''; }
    if (action === 'say' && typeof v?.text === 'string' && ['pt', 'en'].includes(v.lang) && !convo.busy) convo.tell(v.text.slice(0, 2000), v.lang).catch(() => {});
    return '';
  });
  handle('game', async (action, v) => {
    if (action === 'set') setGaming(v === true);
    else if (action === 'heavy' || action === 'close') {
      const [s, wins, list] = await Promise.all([helper.call('status', { ms: 500 }), helper.call('windows'), helper.call('game', { what: 'known' })]);
      const heavy = heavyApps(s.apps, wins, { known: list, game: gaming.game?.name });
      if (action === 'heavy') return heavy;
      const pick = heavy.filter((a) => Array.isArray(v) && v.includes(a.name)); if (!pick.length) return { closed: [], open: [] };
      const names = pick.map((a) => a.label).join(', ');
      if (!await ask(EN() ? `Close ${names}?` : `Fechar ${names}?`, EN() ? 'They close the normal way. If something is not saved, the program asks you first.' : 'Fecham da maneira normal. Se houver alguma coisa por guardar, o programa pergunta-te primeiro.', EN() ? 'Close' : 'Fechar')) return { canceled: true };
      const mine = (w) => pick.some((a) => a.name.toLowerCase() === w.process.toLowerCase());
      for (const w of wins.filter(mine)) await helper.call('window', { hwnd: w.hwnd, pid: w.pid, action: 'close' }).catch(() => {});
      let left = []; for (let i = 0; i < 12; i++) { await new Promise((r) => setTimeout(r, 300)); left = (await helper.call('windows')).filter(mine); if (!left.length) break; }
      const open = pick.filter((a) => left.some((w) => w.process.toLowerCase() === a.name.toLowerCase())).map((a) => a.label);
      return { closed: pick.map((a) => a.label).filter((l) => !open.includes(l)), open };
    }
    return gameView();
  });
  // Botões da lista de ficheiros e pastas a mais onde procurar.
  handle('file', async (action, v) => {
    if (action === 'open' || action === 'reveal') { tools.beginTurn(''); const r = await tools.runTool('open_file', { id: Number(v), ...(action === 'reveal' ? { in_folder: true } : {}) }); return r.say ? r.say[EN() ? 'en' : 'pt'] : r.error ? r.text : ''; }
    if (action === 'pin') return tools.files.pin(Number(v));
    if (action === 'folder') { const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] }), d = r.filePaths?.[0]; if (d && !r.canceled && !config.data.fileFolders.includes(d)) { config.data.fileFolders = [...config.data.fileFolders, d].slice(0, 10); config.save(); } return view(); }
    if (action === 'unfolder') { config.data.fileFolders = config.data.fileFolders.filter((x) => x !== v); config.save(); return view(); }
    return null;
  });
  handle('known', (action, v) => {
    let r = { ok: true };
    if (action === 'start' || action === 'test') { r = action === 'test' ? known.test() : known.start(v && typeof v === 'object' ? v : {}); vad.postMessage({ type: 'reset' }); }
    else if (action === 'stop') { known.stop(); vad.postMessage({ type: 'reset' }); }
    else if (action === 'skip') known.skip();
    else if (action === 'remove') known.remove(v);
    else if (action === 'only') { if (typeof v === 'boolean' && (!v || known.people.length)) config.update({ knownOnly: v }); gate.reset(); }
    settleVoices();
    return { ...knownView(), error: r.code || '' };
  });
  handle('mic-learn', async (pcm) => {
    if (!(pcm instanceof Float32Array) || pcm.length > 16000 * 12 || !vadReady) return { ok: false, config: view() };
    const id = ++measureId, level = await new Promise((r) => { measures.set(id, r); setTimeout(() => { measures.delete(id); r(0); }, 8000); vad.postMessage({ type: 'measure', id, pcm }); });
    if (!(level > 0.0015)) return { ok: false, config: view() };
    saveVoice(level);
    return { ok: true, config: view() };
  });
  handle('forget-key', (provider) => { config.forget(provider); return view(); });
  handle('settings', (patch) => {
    const allowed = { pointer: ['own', 'user'], language: ['pt', 'en', 'auto'], voice: ['auto', 'windows'], hearing: ['auto', 'local'], localSize: ['accurate', 'fast'],
      wakeMode: ['wake', 'always'], wakeWord: ['jarvis', 'skydive', 'openskydive', 'custom'], gameAuto: [true, false], gameListen: ['shortcut', 'normal'], wakeLevel: ['low', 'normal', 'high'], overlay: [true, false], updates: [true, false], season: ['auto', 'never'], seasonSnow: [true, false], seasonSounds: [true, false], screenImage: [true, false], fallback: [true, false], saveChats: [true, false], sidebar: [true, false], micLevel: Object.keys(MIC_LEVELS), noise: ['off', 'normal', 'strong'] };
    for (const [k, v] of Object.entries(patch)) {
      if (allowed[k]?.includes(v)) config.data[k] = v;
      else if (k === 'provider' && Object.hasOwn(providers, v) && config.isReady(v)) config.data.provider = v;
      else if (k === 'model' && view().modelLists[config.data.provider]?.includes(v)) config.data.models[config.data.provider === 'openskydive' ? 'groq' : config.data.provider] = v;
      else if (k === 'skydive') {
        const s = config.data.skydive;
        if (['groq', 'local'].includes(v?.engine)) s.engine = v.engine;
        if (Object.hasOwn(ollama.MODELS, v?.model)) s.model = v.model;
      }
      else if (k === 'speed' && v >= 0.7 && v <= 1.6) config.data.speed = Math.round(v * 20) / 20;
      else if (k === 'volume' && v >= 0 && v <= 100) config.data.volume = Math.round(v);
      else if (k === 'micId' && typeof v === 'string' && v.length < 200) config.data.micId = v;
      else if (k === 'voiceNames') { for (const l of ['pt', 'en']) if (v?.[l] === '' || voices?.some((x) => x.id === v?.[l])) config.data.voiceNames[l] = v[l]; }
      else if (k === 'cloudVoice' && cloud.VOICES[config.data.provider]?.includes(v)) config.data.cloudVoices[config.data.provider] = v;
      else if (k === 'permissions') { for (const [g, l] of Object.entries(v || {})) if (Object.hasOwn(GROUPS, g) && LEVELS.includes(l)) config.data.permissions[g] = l; }
      else if (k === 'callQuiet' && typeof v === 'boolean') config.data.callQuiet = v;
      else if (k === 'callApps') { for (const [id, x] of Object.entries(v || {})) if (Object.hasOwn(APPS, id) && typeof x === 'boolean') config.data.callApps[id] = x; }
      else if (k === 'callExtra' && Array.isArray(v)) config.data.callExtra = [...new Set(v.filter((n) => typeof n === 'string' && EXE.test(n)).map((n) => n.toLowerCase()))].slice(0, 10);
      else if (k === 'wakeCustom') config.data.wakeCustom = cleanPhrase(v) || config.data.wakeCustom;
      else if (k === 'appearance') { config.data.appearance = mergeAppearance(config.data.appearance, v || {}); applyAppearance(); }
    }
    config.save();
    if ('season' in patch) { shownParty = JSON.stringify(party()); applyAppearance(); }
    if ('gameListen' in patch || 'gameAuto' in patch) { if (gaming.on) convo.sleep(); settleVoices(); send('game', gameView()); }
    if ('callQuiet' in patch) watchCalls();
    if (Object.keys(patch).some((k) => k.startsWith('call'))) watch.tick();
    if (['micLevel', 'noise', 'micId'].some((k) => k in patch)) tuneVad();
    sendOverlay({ language: config.data.language });
    updateOverlay();
    if ('provider' in patch) { warned.clear(); voiceBack = 0; }
    return view();
  });
  // Prepara já o que for lento, para a primeira frase não esperar.
  handle('warm-up', async () => {
    if (gaming.on) return true;
    helper.call('voices').then((v) => { voices = v; }).catch((e) => send('error', { code: 'other', detail: e.message }));
    try {
      if (wakePhrase()) await localStt(null, { size: 'fast' });
      // Com a ativação pronta já se pode chamar por ele: o modelo grande acaba de carregar por trás.
      const rest = usesCloudHearing() ? null : localStt(null);
      if (wakePhrase()) rest?.catch((e) => send('error', { code: 'localstt', detail: e.message })); else await rest;
      const s = config.data.skydive;
      if (config.data.provider === 'openskydive' && s.engine === 'local') {
        send('loading-ai');
        await ollama.warm(s.model, localPrompt(config.data.language, memory.facts, memory.name)).catch((e) => send('error', { code: e.code, detail: e.message }));
      }
      return true;
    } catch (e) { send('error', { code: 'localstt', detail: e.message }); return false; } finally { warm = true; }
  });
  handle('key-page', (p) => { if (Object.hasOwn(KEY_PAGES, p)) return shell.openExternal(KEY_PAGES[p]); });
  on('mic', (value) => {
    micOn = !!value;
    vad.postMessage({ type: 'reset' }); gate.reset();
    if (!micOn || !convo.busy) convo.sleep(); // ligar o microfone não cancela um pedido já feito
    sendOverlay({ mic: micOn });
    updateOverlay();
  });
  on('frame', (frame) => {
    if (frame?.length !== 512) return;
    if (known.learning) { if (vadReady) vad.postMessage({ type: 'frame', frame }); return; }
    if (hold) { if (hold.frames.length < 870) hold.frames.push(Float32Array.from(frame)); return; } // até 28 s, o que o reconhecimento lê de uma vez
    if (micOn && !quiet && vadReady) vad.postMessage({ type: 'frame', frame });
  });
  on('text', (t) => {
    if (typeof t !== 'string' || !t.trim()) return;
    t = t.trim().slice(0, 8000);
    const s = t.startsWith('/') ? slash(t, { pluginOn: (p) => tools.plugins.on(p) }) : null;
    if (s?.ui) return send('ui', s.ui);
    convo.onText(s?.ask || t);
  });
  // Segurar o botão: o som desta frase não passa pelo detetor nem pela frase de ativação, e vale mesmo em chamada ou pausa.
  let hold = null;
  on('hold', (phase) => {
    if (phase === 'begin') { hold = { frames: [], firm: false }; vad.postMessage({ type: 'reset' }); gate.reset(); }
    else if (!hold) return;
    else if (phase === 'firm') { hold.firm = true; convo.holdStart(); }
    else {
      const { frames, firm } = hold; hold = null;
      vad.postMessage({ type: 'reset' });
      if (!firm) return;
      let loud = 0;
      const pcm = new Float32Array(frames.length * 512);
      frames.forEach((f, i) => { pcm.set(f, i * 512); let e = 0; for (const v of f) e += v * v; if (Math.sqrt(e / 512) > 0.004) loud++; });
      const heard = phase === 'end' && loud >= 4;
      if (!heard && phase === 'end') send('notice', { code: 'nothing' });
      // Quem segura o botão é a própria pessoa: vai-se acertando o volume da voz dela, aos poucos.
      if (heard && myVoice()) { const now = loudness(pcm); if (now > 0) { saveVoice(myVoice() * Math.min(10, Math.max(0.1, now / VOICE)) ** 0.3); send('config', view()); } }
      convo.holdEnd(heard ? pcm : null, micOn && !quiet);
    }
    sendOverlay({ hold: !!hold?.firm }); updateOverlay();
  });
  on('stop', () => { convo.interrupt(); convo.rest(); });
  on('talking', (v) => { inTalk = !!v; updateOverlay(); });
  on('new-chat', () => convo.reset());
  on('wake', () => { if (micOn && !quiet) { gate.allowNext(); convo.wake(); } });
  on('pause', (minutes) => { if ([15, 60, -1].includes(minutes)) { config.update({ pauseUntil: minutes < 0 ? -1 : Date.now() + minutes * 60_000 }); applyQuiet(); } });
  on('resume', resume);
  // Programas abertos ou a usar o microfone, para juntar à lista. Só os nomes.
  handle('call-candidates', async () => {
    const skip = new Set(['openskydive', 'electron', 'explorer', 'applicationframehost', 'textinputhost', 'systemsettings', 'shellexperiencehost', 'searchhost', ...config.data.callExtra, ...Object.values(APPS).flatMap((a) => a.exe)]);
    const open = await helper.call('windows').then((l) => l.map((w) => String(w.process || '').toLowerCase()), () => []);
    return [...new Set([...watch.others(), ...open])].filter((n) => EXE.test(n) && !skip.has(n)).sort();
  });
  on('playback-done', () => convo.onPlaybackDone());

  /* ---------- conta ---------- */
  const SAVE_KIND = [{ name: 'OpenSkydive', extensions: ['skydive'] }];
  const signin = new SignIn({ open: (u) => shell.openExternal(u), copy: (s) => clipboard.writeText(s), en: EN, changed: () => send('signin', signin.view()) });
  // O que ficou na app de antes das contas, lido com a chave do Windows, só quando a pessoa pede para o juntar.
  const outside = () => {
    if (!own(root).length) return null;
    const c = new Config(root, safeStorage), m = new Memory(root, safeStorage), l = (n) => new Store(root, n, safeStorage, []).data;
    return { memory: { name: m.name, say: m.say, facts: m.facts }, chats: new Chats(root, safeStorage).sorted(), notes: l('notes'), reminders: l('reminders'), voices: l('voices'), keys: Object.fromEntries(Object.keys(c.data.keys).map((k) => [k, c.key(k)]).filter(([, k]) => k)) };
  };
  handle('account', accountActions({
    signin, outside, profile, version: VERSION, config, memory, chats, plugins, known, cleanPhrase, ask, en: EN, copy: (s) => copySecret(s), trash: (f) => shell.trashItem(path.resolve(f)),
    dialog: { save: (name) => dialog.showSaveDialog(win, { defaultPath: path.join(app.getPath('documents'), name), filters: SAVE_KIND }), open: () => dialog.showOpenDialog(win, { properties: ['openFile'], filters: SAVE_KIND }) },
    restart: () => { app.relaunch({ args: process.argv.slice(1).filter((a) => a !== '--hidden') }); app.quit(); },
    imported: () => { settleVoices(); tuneVad(); watchCalls(); applyQuiet(); applyAppearance(); updateOverlay(); return view(); },
  }));

  /* ---------- aparência ---------- */
  const backgroundFile = path.join(profile.dir, profile.id ? 'background.dat' : 'background.jpg'); // numa conta, a fotografia também fica no cofre
  const backgroundUrl = () => {
    try { const raw = fs.readFileSync(backgroundFile); return `data:image/jpeg;base64,${profile.id ? profile.safe.decryptString(raw) : raw.toString('base64')}`; } catch { return null; }
  };
  const dropBackground = () => { fs.rmSync(backgroundFile, { force: true }); forgetIn(profile.dir, path.basename(backgroundFile)); };
  function applyAppearance() {
    const a = look();
    win?.webContents.setZoomFactor(ZOOM[a.size]);
    sendOverlay({ colors: a, party: party() }); sendCursor({ main: a.main });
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
    const jpg = img.toJPEG(88); writeAtomic(backgroundFile, profile.id ? profile.safe.encryptString(jpg.toString('base64')) : jpg);
    config.update({ appearance: { ...mergeAppearance(config.data.appearance, {}), image: true } });
    return { config: view(), url: backgroundUrl() };
  });
  handle('remove-background', () => {
    dropBackground();
    config.update({ appearance: { ...config.data.appearance, image: false } });
    return view();
  });
  handle('reset-appearance', () => {
    dropBackground();
    config.update({ appearance: { ...DEFAULT } });
    applyAppearance();
    return view();
  });

  /* ---------- indicador flutuante ---------- */
  let inTalk = false, mutedThere = false; // mutedThere: silenciado no próprio indicador, que por isso não desaparece
  // Aparece quando a janela principal não está à frente, para se saber sempre o que a app está a fazer.
  function updateOverlay() {
    if (!overlay || overlay.isDestroyed() || !win || win.isDestroyed()) return;
    if (win.isFocused() && !win.isMinimized()) mutedThere = false;
    const show = !gaming.on && (controlling || config.data.overlay && inTalk && (micOn || hold || mutedThere || convo.busy || quiet?.why === 'pause') && (!win.isFocused() || win.isMinimized()));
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
    sendOverlay({ language: config.data.language, colors: look(), party: party(), state: convo.state, mic: micOn, quiet });
    updateOverlay();
  }
  const onOverlay = (name, fn) => ipcMain.on(name, (e, v) => { if (overlay && e.sender === overlay.webContents) fn(v); });
  // O microfone vive na janela principal: o indicador só lhe diz o que a pessoa fez no botão.
  onOverlay('overlay-press', (phase) => { if (['begin', 'firm', 'end', 'cancel', 'click'].includes(phase)) { if (phase === 'click') mutedThere = true; send('press', phase); } });
  onOverlay('overlay-stop', () => { convo.interrupt(); convo.rest(); });
  onOverlay('overlay-resume', resume);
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
  let falls = 0;
  win.webContents.on('render-process-gone', (e, d) => { if (!closing && d.reason !== 'clean-exit' && ++falls <= 3) { micOn = false; hold = null; win.webContents.reload(); } });
  const ready = config.data.provider && config.isReady(config.data.provider);
  // Ao iniciar com o Windows fica minimizada, já à espera de ser chamada.
  win.once('ready-to-show', () => (startedHidden && ready ? win.minimize() : win.show()));
  setShortcut(config.data.shortcut);
  for (const ev of ['focus', 'blur', 'minimize', 'restore', 'show']) win.on(ev, () => setImmediate(() => { updateOverlay(); if (!win.isDestroyed()) send('seen', win.isVisible() && !win.isMinimized()); }));
  win.on('closed', () => { for (const o of [overlay, numbersWin, cursorWin]) if (o && !o.isDestroyed()) o.destroy(); });
  await win.loadFile(UI);
  applyAppearance();
  await createOverlay();
  tools.plugins.start(); keepTimes();
  watchCalls(); applyQuiet();
  if (config.trouble) send('error', { code: `save${config.trouble}` }); else if (profile.backup.failed) send('error', { code: 'savecopy' });
  powerMonitor.on('resume', () => tools.plugins.wakeUp()); // o PC esteve suspenso

  app.on('window-all-closed', () => app.quit());
  app.on('will-quit', () => { closing = true; clearInterval(quietClock); clearInterval(gameClock); clearInterval(translatorClock); clearInterval(updateClock); updates.cancel(); signin.cancel(); globalShortcut.unregisterAll(); convo.interrupt(); plugins.stop(); helper.stop(); mcp.close(); browser.close(); controlHelper.stop(); preparing?.abort(); ollama.stop(); vad.kill(); stt?.kill(); });
}
