'use strict';
// Página de entrada: aparece sempre que a app abre, e nada da app existe antes dela. Sem conversas, chaves, nome nem microfone.
// A palavra-passe serve para abrir o cofre e não fica em lado nenhum. Entrar com email ou com o login automático não usa a internet.
const path = require('node:path'), { pathToFileURL } = require('node:url');
const { BrowserWindow, ipcMain, clipboard, Menu, shell, Notification, screen } = require('electron');
const { SignIn } = require('./signin'), { carry, own } = require('./profile'), { backup } = require('./saves'), { readTimes, Waiting } = require('./alarms');
const PAGE = path.join(__dirname, '..', 'ui', 'login.html');
const CODES = new Set(['wrong', 'wait', 'short', 'long', 'weak', 'gone', 'name', 'email', 'mailtaken', 'taken', 'full', 'encryption', 'nopass', 'noauto', 'nokey', 'linktaken', 'denied', 'expired', 'google', 'googleport', 'nogoogle', 'canceled', 'net', 'copy', 'ENOSPC']);
const plain = (e) => ({ ok: false, code: CODES.has(e.code) ? e.code : 'other', wait: e.wait || 0 });
// O código copiado sai da área de transferência ao fim de um minuto, se ainda lá estiver.
function copySecret(s, clip = clipboard) { clip.writeText(s); setTimeout(() => { if (clip.readText() === s) clip.clear(); }, 60_000); }
function gate(accounts, { root, safe, lang = 'pt', hidden = false, shown = () => {}, signin = null } = {}) {
  return new Promise((resolve) => {
    Menu.setApplicationMenu(null); let result = null, ready = null, who = null; const names = [], en = lang === 'en'; // who: conta Google ou GitHub já confirmada, à espera de um cofre
    const w = new BrowserWindow({ width: 480, height: Math.min(900, screen.getPrimaryDisplay().workAreaSize.height - 20), minWidth: 380, minHeight: 520, show: false, backgroundColor: '#101a2c', title: 'OpenSkydive', icon: path.join(__dirname, '..', 'assets', 'icon.ico'), webPreferences: { partition: 'login', preload: path.join(__dirname, 'login-preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' } });
    const send = (n, v) => { if (!w.isDestroyed()) w.webContents.send(`login-${n}`, v); };
    const social = signin || new SignIn({ open: (u) => shell.openExternal(u), copy: (s) => clipboard.writeText(s), en: () => en, changed: () => send('social', social.view()) });
    const waiting = new Waiting({ list: readTimes({ dirs: accounts.all.map((a) => accounts.dir(a.id)), root, safe }), ring: (r) => { send('ring', r); try { if (!w.isDestroyed()) w.flashFrame(true); if (Notification.isSupported()) new Notification({ title: 'OpenSkydive', body: r.reminder ? (en ? 'You have a reminder. Sign in to see it.' : 'Tens um lembrete. Entra para o veres.') : (en ? 'It is time. Sign in to see what for.' : 'Está na hora. Entra para veres de quê.'), silent: true }).show(); } catch {} } });
    const close = () => { waiting.stop(); social.cancel(); for (const n of names) ipcMain.removeHandler(`login-${n}`); };
    const finish = (r) => { if (result) return; result = r || {}; close(); resolve(r); setTimeout(() => { if (!w.isDestroyed()) w.destroy(); }, 0); };
    const on = (n, fn) => { names.push(n); ipcMain.handle(`login-${n}`, async (e, ...a) => { if (e.sender !== w.webContents || e.senderFrame?.url !== pathToFileURL(PAGE).href) throw new Error('origem'); try { return { ok: true, ...await fn(...a) }; } catch (x) { return plain(x); } }); };
    // Ligar uma conta Google ou GitHub só depois de o cofre abrir, e só porque a pessoa o pediu.
    const inside = (r, link) => { if (link === true && who) accounts.link(r.id, r.key, who); return { id: r.id, key: r.key }; };
    on('info', () => ({ lang, count: accounts.all.length, full: accounts.all.length >= 5, autos: accounts.autos(), google: social.google, data: own(root).length > 0 }));
    on('login', async (v) => { const r = inside(await accounts.login(v?.email, v?.password, v?.auto === true), v?.link); finish(r); });
    on('auto', (id) => finish(accounts.enterAuto(String(id))));
    on('create', async (v) => {
      const bring = own(root).length > 0 && (accounts.all.length === 0 || v?.bring === true); let bad = 0; if (v?.social !== true) who = null; else if (!who) throw Object.assign(new Error('expired'), { code: 'expired' });
      const r = await accounts.create({ name: v?.name, email: v?.email, password: who ? undefined : v?.password ?? '', link: who || undefined, auto: v?.auto === true }, async (dir, to) => { if (!bring) return; backup(root, 'antes-da-conta'); /* sem espaço para a cópia, não se cria */ bad = carry(root, safe, dir, to, own(root)); });
      ready = r; return { code: r.code, bad, bring };
    });
    on('recover', async (v) => { ready = await accounts.recoverBy(v?.email, v?.code, v?.password, v?.auto === true); return { code: ready.code }; });
    on('copy', () => { if (ready) copySecret(ready.code); });
    on('enter', () => { if (ready) finish({ id: ready.id, key: ready.key }); }); // só depois de guardar o código
    on('social', async (provider) => {
      who = null; const me = await social.start(String(provider)); if (!w.isDestroyed()) { if (w.isMinimized()) w.restore(); w.focus(); }
      who = me; const r = accounts.enterLink(me); if (r) { finish(r); return {}; } // já ligada a uma conta deste PC
      return { fresh: true, provider: me.provider, name: me.name, email: me.email, known: !!me.email && accounts.view().some((a) => a.email === me.email) };
    });
    on('github', () => social.openGithub()); on('stop', () => { who = null; social.cancel(); });
    w.webContents.setWindowOpenHandler(() => ({ action: 'deny' })); w.webContents.on('will-navigate', (e) => e.preventDefault());
    w.once('ready-to-show', () => (hidden ? w.minimize() : w.show())); w.on('closed', () => finish(null)); shown(w); w.loadFile(PAGE);
  });
}
module.exports = { gate, copySecret };
