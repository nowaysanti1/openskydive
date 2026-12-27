'use strict';
// O Chrome só do OpenSkydive: perfil à parte (sem as contas da pessoa) e comandado por um canal privado, sem porta aberta na rede.
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

// Corre dentro da página, num mundo isolado: a página não lhe consegue mexer.
function agent() {
  const PICK = 'a[href],button,input:not([type=hidden]),textarea,select,summary,[contenteditable=""],[contenteditable=true],[role=button],[role=link],[role=tab],[role=menuitem],[role=menuitemradio],[role=option],[role=checkbox],[role=radio],[role=switch],[role=combobox],[role=textbox],[role=searchbox],[onclick]';
  const TYPES = { a: 'Hyperlink', button: 'Button', textarea: 'Edit', select: 'ComboBox', link: 'Hyperlink', tab: 'TabItem', menuitem: 'MenuItem', menuitemradio: 'MenuItem', option: 'ListItem', checkbox: 'CheckBox', radio: 'RadioButton', switch: 'CheckBox', combobox: 'Edit', textbox: 'Edit', searchbox: 'Edit', summary: 'Button' };
  const tidy = (s) => String(s || '').replace(/\s+/g, ' ').trim().slice(0, 200);
  const name = (e) => {
    const by = (e.getAttribute('aria-labelledby') || '').split(/\s+/).filter(Boolean).map((id) => e.getRootNode().getElementById?.(id)?.textContent).join(' ');
    const input = /^(INPUT|TEXTAREA|SELECT)$/.test(e.tagName);
    // Primeiro o que a pessoa vê escrito; o nome interno pode ser outro.
    return tidy((!input && !e.isContentEditable && tidy(e.innerText)) || e.getAttribute('aria-label') || by || (input && [...(e.labels || [])].map((l) => l.innerText).join(' ')) || (input && /^(submit|button|reset)$/.test(e.type) && (e.value || e.type)) || e.getAttribute('placeholder') || e.getAttribute('title') || e.querySelector?.('img[alt]')?.alt || (input && e.name));
  };
  const type = (e) => {
    const role = e.getAttribute('role');
    if (e.tagName === 'INPUT') return /^(submit|button|reset|image|file|color)$/.test(e.type) ? 'Button' : { checkbox: 'CheckBox', radio: 'RadioButton' }[e.type] || 'Edit';
    return TYPES[role] || TYPES[e.tagName.toLowerCase()] || (e.isContentEditable ? 'Edit' : 'Button');
  };
  const secret = (e) => e.type === 'password' || /cc-|password|one-time-code/.test(e.autocomplete || '');
  const deep = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a; };
  const editable = (e) => !!e && !e.readOnly && !e.disabled && (e.isContentEditable || e.tagName === 'TEXTAREA' || (e.tagName === 'INPUT' && type(e) === 'Edit'));
  let list = [], board = null;
  const clear = () => { board?.remove(); board = null; };
  return {
    scan() {
      list = [];
      const out = [];
      const walk = (root) => {
        for (const e of root.querySelectorAll('*')) {
          if (e.shadowRoot) walk(e.shadowRoot);
          if (list.length >= 600 || !e.matches(PICK) || e.disabled) continue;
          const r = e.getBoundingClientRect();
          if (r.width < 4 || r.height < 4 || !e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
          const on = r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight;
          out.push({ i: list.push(e) - 1, name: name(e), alt: tidy(e.getAttribute('aria-label')), type: type(e), url: e.href || '', x: r.x, y: r.y, w: r.width, h: r.height, password: secret(e), off: !on });
        }
      };
      walk(document);
      return out;
    },
    // Volta a confirmar que é o mesmo elemento, que está à vista e que nada o tapa.
    aim(i, was) {
      const e = list[i];
      if (!e?.isConnected || name(e) !== was) return { error: 'changed' };
      let r = e.getBoundingClientRect();
      if (r.top < 0 || r.bottom > innerHeight || r.left < 0 || r.right > innerWidth) { e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); r = e.getBoundingClientRect(); }
      for (const q of [r, ...e.getClientRects()]) for (const [fx, fy] of [[0.5, 0.5], [0.2, 0.5], [0.8, 0.5]]) {
        const x = q.x + q.width * fx, y = q.y + q.height * fy;
        let hit = document.elementFromPoint(x, y);
        while (hit?.shadowRoot) { const n = hit.shadowRoot.elementFromPoint(x, y); if (!n || n === hit) break; hit = n; }
        for (let h = hit; h; h = h.parentNode || h.host) if (h === e) return { x, y };
        if (hit && [...(e.labels || [])].some((l) => l.contains(hit))) return { x, y };
      }
      return { error: 'covered' };
    },
    at(x, y) { const e = document.elementFromPoint(x, y)?.closest(PICK); return { name: e ? name(e) : '' }; },
    focus() {
      const e = deep();
      if (!e || e === document.body) return { known: true, editable: false, password: false, name: '' };
      if (/^I?FRAME$/.test(e.tagName)) return { known: false, editable: false, password: false, name: '' };
      const send = e.form?.querySelector('[type=submit],button:not([type])');
      return { known: true, editable: editable(e), password: secret(e), name: `${name(e)} ${e.name || ''} ${e.getAttribute('placeholder') || ''}`, submit: send ? name(send) : '', many: e.isContentEditable || e.tagName === 'TEXTAREA' };
    },
    scroll(dx, dy, end) {
      const mid = document.elementFromPoint(innerWidth / 2, innerHeight / 2);
      let e = mid;
      const can = (n) => (dy ? n.scrollHeight > n.clientHeight + 4 : n.scrollWidth > n.clientWidth + 4) && /auto|scroll/.test(getComputedStyle(n)[dy ? 'overflowY' : 'overflowX']);
      while (e && !can(e)) e = e.parentElement;
      e ||= document.scrollingElement;
      e.scrollBy({ left: dx * (end ? 1e7 : innerWidth), top: dy * (end ? 1e7 : innerHeight), behavior: end ? 'instant' : 'smooth' });
    },
    mark(items) {
      clear();
      if (!items) return;
      board = document.createElement('div');
      board.style.cssText = 'all:initial;position:fixed;inset:0;pointer-events:none;z-index:2147483647';
      const root = board.attachShadow({ mode: 'closed' });
      for (const { n, x, y } of items) {
        const b = document.createElement('b');
        b.textContent = n;
        b.style.cssText = `position:absolute;left:${Math.max(0, x)}px;top:${Math.max(0, y)}px;min-width:14px;padding:1px 5px;text-align:center;font:600 14px/18px Bahnschrift,"Segoe UI",sans-serif;color:#101a2c;background:#ffc53d;border:1px solid #101a2c;border-radius:4px`;
        root.append(b);
      }
      document.documentElement.append(board);
    },
    info: () => ({ title: document.title, url: location.href, w: innerWidth, h: innerHeight, ready: document.readyState, age: performance.now(), sx: screenX + (outerWidth - innerWidth) / 2, sy: screenY + outerHeight - innerHeight - Math.max(0, (outerWidth - innerWidth) / 2) }),
  };
}

function findChrome() {
  if (process.env.OPENSKYDIVE_CHROME === 'off') return null; // testes que não querem abrir sites
  return [process.env.ProgramFiles, process.env['ProgramFiles(x86)'], process.env.LOCALAPPDATA].filter(Boolean)
    .map((d) => path.join(d, 'Google', 'Chrome', 'Application', 'chrome.exe')).find((p) => fs.existsSync(p)) || null;
}

const KEY = { enter: ['Enter', 13, '\r'], tab: ['Tab', 9], 'shift+tab': ['Tab', 9, , 8], escape: ['Escape', 27], space: [' ', 32, ' '], backspace: ['Backspace', 8], delete: ['Delete', 46], up: ['ArrowUp', 38], down: ['ArrowDown', 40], left: ['ArrowLeft', 37], right: ['ArrowRight', 39], home: ['Home', 36], end: ['End', 35], page_up: ['PageUp', 33], page_down: ['PageDown', 34], newline: ['Enter', 13, '\r', 8] };
const COMMAND = { select_all: ['a', 65, 'selectAll'], copy: ['c', 67, 'copy'], cut: ['x', 88, 'cut'], paste: ['v', 86, 'paste'], undo: ['z', 90, 'undo'], redo: ['y', 89, 'redo'], delete_last_word: ['Backspace', 8, 'deleteWordBackward'] };

class Browser {
  // showTab: mostra a aba nova sem trazer a janela para a frente (o Chrome sozinho roubava o foco).
  constructor({ profile, args = [], showTab = async () => {}, hold = async () => {} }) { this.showTab = showTab; this.hold = hold; // hold: enquanto abre, não tira a pessoa da janela onde está
    this.profile = profile; this.args = args; this.reset(); }
  reset() { this.proc = null; this.id = 1; this.waiting = new Map(); this.tabs = []; this.worlds = new Map(); this.sessions = new Map(); }
  get available() { return !!findChrome(); }
  get open() { return !!this.proc && this.tabs.length > 0; }
  canPress(k) { return !!(COMMAND[k] || KEY[k] || ['back', 'forward', 'refresh', 'new_tab'].includes(k)); }
  get pid() { return this.proc?.pid || 0; }

  async start() {
    if (this.proc) return;
    fs.mkdirSync(this.profile, { recursive: true });
    // Sem janela no arranque: abre-se depois, em segundo plano, para não tirar a pessoa do que está a fazer.
    const proc = spawn(findChrome(), [`--user-data-dir=${this.profile}`, '--remote-debugging-pipe', '--no-startup-window', '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--autoplay-policy=no-user-gesture-required', '--hide-crash-restore-bubble',
      '--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling', '--disable-features=CalculateNativeWinOcclusion', ...this.args], { stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'] });
    this.reset();
    this.proc = proc;
    const gone = () => { if (this.proc !== proc) return; const w = this.waiting; this.reset(); for (const p of w.values()) p.reject(new Error('closed')); };
    proc.on('exit', gone); proc.on('error', gone);
    proc.stdio[3].on('error', () => {}); proc.stdio[4].on('error', () => {});
    let buf = [];
    proc.stdio[4].on('data', (d) => {
      let i;
      while ((i = d.indexOf(0)) >= 0) { buf.push(d.subarray(0, i)); const m = Buffer.concat(buf).toString(); buf = []; d = d.subarray(i + 1); if (this.proc === proc) this.receive(JSON.parse(m)); }
      if (d.length) buf.push(d);
    });
    await this.send('Target.setDiscoverTargets', { discover: true });
  }
  receive(m) {
    if (m.id) { const p = this.waiting.get(m.id); this.waiting.delete(m.id); if (p) m.error ? p.reject(new Error(m.error.message)) : p.resolve(m.result); return; }
    const p = m.params;
    if (m.method === 'Target.targetCreated' && p.targetInfo.type === 'page') { if (!this.tabs.includes(p.targetInfo.targetId)) this.tabs.push(p.targetInfo.targetId); }
    else if (m.method === 'Target.targetDestroyed') { this.tabs = this.tabs.filter((t) => t !== p.targetId); this.sessions.delete(p.targetId); }
    else if (m.method === 'Target.detachedFromTarget') { for (const [t, s] of this.sessions) if (s === p.sessionId) this.sessions.delete(t); }
    else if (m.method === 'Page.frameNavigated' && !p.frame.parentId) this.worlds.delete(m.sessionId);
    else if (m.method === 'Page.javascriptDialogOpening') this.dialog = m.sessionId;
    else if (m.method === 'Page.javascriptDialogClosed') this.dialog = null;
  }
  send(method, params = {}, sessionId, ms = 10_000) {
    return new Promise((resolve, reject) => {
      if (!this.proc) return reject(new Error('closed'));
      const id = this.id++;
      const t = setTimeout(() => { this.waiting.delete(id); reject(new Error(this.dialog ? 'dialog' : 'slow')); }, ms);
      const done = (f) => (v) => { clearTimeout(t); f(v); };
      this.waiting.set(id, { resolve: done(resolve), reject: done(reject) });
      this.proc.stdio[3].write(`${JSON.stringify({ id, method, params, sessionId })}\0`);
    });
  }
  async session() {
    const t = this.tabs.at(-1);
    if (!t) throw new Error('closed');
    let s = this.sessions.get(t);
    if (!s) {
      s = (await this.send('Target.attachToTarget', { targetId: t, flatten: true })).sessionId;
      this.sessions.set(t, s);
      await this.send('Page.enable', {}, s);
      await this.send('Emulation.setFocusEmulationEnabled', { enabled: true }, s); // a página porta-se como se estivesse à frente
    }
    return s;
  }
  async go(url) { const r = await this.send('Page.navigate', { url }, await this.session()); if (r.errorText) throw new Error('slow'); }
  // Chama uma função do agente na página atual.
  async page(fn, ...args) {
    const s = await this.session();
    for (let i = 0; ; i++) {
      try {
        if (!this.worlds.has(s)) {
          const { frameTree } = await this.send('Page.getFrameTree', {}, s);
          const { executionContextId } = await this.send('Page.createIsolatedWorld', { frameId: frameTree.frame.id, worldName: 'openskydive' }, s);
          await this.send('Runtime.evaluate', { contextId: executionContextId, expression: `globalThis.sky ||= (${agent})(); 0` }, s);
          this.worlds.set(s, executionContextId);
        }
        const r = await this.send('Runtime.evaluate', { contextId: this.worlds.get(s), expression: `sky.${fn}(...${JSON.stringify(args)})`, returnByValue: true }, s);
        if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
        return r.result.value;
      } catch (e) {
        this.worlds.delete(s);
        if (i >= 2 || !/context|navigated|frame/i.test(e.message)) throw e;
        await new Promise((r) => setTimeout(r, 150));
      }
    }
  }
  async openUrl(url) {
    await this.start();
    const first = !this.tabs.length;
    await this.hold(this.pid);
    const { targetId } = await this.send('Target.createTarget', { url, background: true, ...(first ? { newWindow: true } : {}) });
    if (!first) await this.showTab(this.pid);
    this.tabs = [...this.tabs.filter((t) => t !== targetId), targetId];
    await this.settle();
  }
  async settle(ms = 8000) {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      const i = await this.page('info').catch(() => null);
      if (i && i.ready !== 'loading' && i.url !== 'about:blank') return;
      await new Promise((r) => setTimeout(r, 120));
    }
  }
  async mouse(type, x, y, more = {}) { await this.send('Input.dispatchMouseEvent', { type, x, y, ...more }, await this.session()); }
  async clickAt(x, y, button = 'left', count = 1) {
    await this.hold(this.pid); // um link pode abrir uma aba nova
    await this.mouse('mouseMoved', x, y);
    for (let c = 1; c <= count; c++) { await this.mouse('mousePressed', x, y, { button, buttons: button === 'right' ? 2 : 1, clickCount: c }); await this.mouse('mouseReleased', x, y, { button, clickCount: c }); }
  }
  async insert(text) { await this.send('Input.insertText', { text }, await this.session()); }
  async key(k) {
    const s = await this.session();
    if (k === 'refresh') return this.send('Page.reload', {}, s);
    if (k === 'back' || k === 'forward') {
      const h = await this.send('Page.getNavigationHistory', {}, s), e = h.entries[h.currentIndex + (k === 'back' ? -1 : 1)];
      if (e) await this.send('Page.navigateToHistoryEntry', { entryId: e.id }, s);
      return e;
    }
    if (k === 'new_tab') return this.openUrl('https://www.google.com/');
    const c = COMMAND[k], [key, code, text, mod] = c || KEY[k] || [];
    if (!key) throw new Error('nokey');
    const base = { key, windowsVirtualKeyCode: code, modifiers: c ? 2 : mod || 0 };
    await this.send('Input.dispatchKeyEvent', { ...base, type: !c && text ? 'keyDown' : 'rawKeyDown', ...(c ? { commands: [c[2]] } : text ? { text } : {}) }, s);
    await this.send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' }, s);
  }
  async shot() { return (await this.send('Page.captureScreenshot', { format: 'jpeg', quality: 70 }, await this.session())).data; }
  // Modo Gaming: guarda os endereços abertos e fecha. false: há texto por enviar nalguma página, por isso fica aberta.
  async pack() {
    if (!this.open) return [];
    const { targetInfos } = await this.send('Target.getTargets'), urls = [];
    for (const id of this.tabs) {
      const t = targetInfos.find((x) => x.targetId === id); if (!t) continue;
      const { sessionId } = await this.send('Target.attachToTarget', { targetId: id, flatten: true });
      const r = await this.send('Runtime.evaluate', { returnByValue: true, expression: `[...document.querySelectorAll('input,textarea,[contenteditable=""],[contenteditable=true]')].some((e)=>e.isContentEditable?e.innerText.trim():/^(checkbox|radio)$/.test(e.type)?e.checked!==e.defaultChecked:!/^(hidden|submit|button)$/.test(e.type)&&e.value!==e.defaultValue&&e.value.trim())` }, sessionId);
      if (r.result?.value !== false) return false;
      if (/^https?:/.test(t.url)) urls.push(t.url);
    }
    this.close(); for (let i = 0; i < 40 && this.proc; i++) await new Promise((r) => setTimeout(r, 100)); // só acaba quando fechou mesmo, para se poder reabrir logo
    return urls;
  }
  close() { const p = this.proc; if (!p) return; this.send('Browser.close').catch(() => {}); setTimeout(() => { try { p.kill(); } catch {} }, 1500).unref(); }
}
module.exports = { Browser, findChrome };
