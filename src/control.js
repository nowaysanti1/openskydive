'use strict';
// O cursor próprio do OpenSkydive: trabalha sem ocupar o rato nem o teclado da pessoa. Nas definições, ela pode escolher que use antes o rato dela. Tudo é procurado neste PC; o que está escrito no ecrã nunca segue para a IA.
const { norm } = require('./text');

const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const KEYS = {
  enter: [0x0D], tab: [0x09], 'shift+tab': [0x10, 0x09], escape: [0x1B], space: [0x20], backspace: [0x08], delete: [0x2E], up: [0x26], down: [0x28], left: [0x25], right: [0x27],
  home: [0x24], end: [0x23], page_up: [0x21], page_down: [0x22], delete_last_word: [0x11, 0x08], select_all: [0x11, 0x41], copy: [0x11, 0x43], cut: [0x11, 0x58], paste: [0x11, 0x56],
  undo: [0x11, 0x5A], redo: [0x11, 0x59], save: [0x11, 0x53], find: [0x11, 0x46], new_tab: [0x11, 0x54], back: [0x12, 0x25], forward: [0x12, 0x27], refresh: [0x74],
};
// Onde trabalhar. Sem nada: o Chrome do OpenSkydive se foi o último usado; senão, a janela que a pessoa tem à frente.
const PLACE = {
  where: { type: 'string', enum: ['openskydive_chrome', 'user_window'], description: 'Leave out to use the last place. openskydive_chrome: your own Chrome window, where you open sites. user_window: the window the user has in front.' },
  app: { type: 'string', description: 'Name of an open program, when the user names one' },
};
const controlDefinitions = [
  { name: 'click', description: 'Click by the words on the thing. If it cannot be found, numbers appear on screen and the user says one. Leave target and number out to click where the pointer is.',
    parameters: obj({ target: { type: 'string', description: 'Words on the button, link or field, or a kind of thing such as "video", "link" or "button"' }, which: { type: 'integer', description: 'Position when there are several, e.g. 2 for "the second video"' }, number: { type: 'integer', description: 'A number shown on screen' }, button: { type: 'string', enum: ['left', 'right'] }, double: { type: 'boolean' }, ...PLACE }, []) },
  { name: 'show_numbers', description: 'Show a number on everything clickable, so the user can choose by number.', parameters: obj({ ...PLACE }, []) },
  { name: 'type_text', description: 'Type text in the chosen field. Never passwords, codes or card numbers. It does not press Enter.', parameters: obj({ text: { type: 'string' }, ...PLACE }, ['text']) },
  { name: 'press_key', description: 'Press a key or shortcut.', parameters: obj({ key: { type: 'string', enum: Object.keys(KEYS) }, times: { type: 'integer' }, ...PLACE }, ['key']) },
  { name: 'move_mouse', description: 'Move the pointer a little (small 40, normal 120, big 350 pixels).', parameters: obj({ direction: { type: 'string', enum: ['left', 'right', 'up', 'down'] }, pixels: { type: 'integer' }, ...PLACE }, ['direction']) },
  { name: 'scroll', description: 'Scroll the page.', parameters: obj({ direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, amount: { type: 'string', enum: ['little', 'page', 'end'] }, ...PLACE }, ['direction']) },
];

// Só com um pedido da própria pessoa: uma página lida na internet não pode mandar no rato.
const ASKED = /cli[cq]|carreg|press|tecla|\bkey|escrev|type|write|dita|apag|delet|erase|copi|copy|\bcola|paste|corta|\bcut|selec|desc[ea]|sob[ea]|scroll|\brola|p[aá]gina|\bpage|\brato|mouse|esquerda|direita|\bleft|\bright|cima|baixo|\bup\b|\bdown|enter|\btab|n[uú]mero|number|\d|preenche|fill|envia|\bsend|desfaz|undo|refaz|guarda|save|procura|search|\babre|\bopen|escolh|choose|pick|tap|volta|back|atualiza|refresh|primeir|segund|terceir|first|second|third|\b(um|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez|one|two|three|four|five|six|seven|eight|nine|ten)\b/i;
// Depois disto não há volta atrás, ou outras pessoas veem.
const RISKY = /\b(envia\w*|send|publica\w*|post|partilha\w*|share|tweet|responder|reply|compra\w*|buy|pagar?|pagamento|pay\w*|checkout|encomend\w*|order|subscrev\w*|subscribe|apaga\w*|elimina\w*|delete|remove\w*|reciclagem|trash|esvazia\w*|empty|transfer\w*|confirma\w*|confirm|doar|donate|instala\w*|install|desinstala\w*|uninstall|format\w*)\b/;
const SECRET_FIELD = /palavra ?passe|password|senha|\bpin\b|\bcvv\b|\bcvc\b|cartao|card number|numero do cartao|credit card|codigo de seguranca|security code|passcode|\biban\b/;
const SECRET_TEXT = /(palavra[- ]?passe|password|senha|\bpin\b|\bcvv\b|\bcvc\b|passcode)\s*(é|e|is|:|=)\s*\S+/i;
const SEARCH = /pesquis|procur|search|endereco|address|\burl\b/;
const CHAT = /whatsapp|telegram|discord|slack|teams|messenger|signal|skype|instagram|outlook|thunderbird|gmail|mail|chat/i;
const SHELL = /^(cmd|powershell|pwsh|windowsterminal|conhost|openconsole|wsl|bash|mintty|regedit)$/i;
const PRIVATE_WINDOW = /^(credentialuibroker|consent|logonui|lockapp)$/i;
const KINDS = [
  [/^(video|videos)$/, (e) => /[?&]v=|\/shorts\/|\/video|vimeo\.com\/\d|\/clip\//.test(e.url), true],
  [/^(link|links|ligacao|hiperligacao)$/, (e) => e.type === 'Hyperlink'],
  [/^(botao|botoes|button)$/, (e) => /Button$/.test(e.type) && e.type !== 'RadioButton'],
  [/^(campo|caixa|caixa de texto|field|text box|textbox|input)$/, (e) => e.type === 'Edit' || e.type === 'Document'],
  [/^(separador|tab)$/, (e) => e.type === 'TabItem'],
];
const SAME = [['entrar', 'iniciar sessao', 'login', 'log in', 'sign in'], ['enviar', 'send'], ['pesquisar', 'procurar', 'pesquisa', 'search'], ['cancelar', 'cancel'], ['seguinte', 'proximo', 'next'], ['voltar', 'anterior', 'back'], ['aceitar', 'accept'], ['definicoes', 'settings'], ['guardar', 'save'], ['continuar', 'continue'], ['fechar', 'close'], ['abrir', 'open'], ['apagar', 'eliminar', 'delete']];

const luhn = (d) => [...d].reverse().reduce((s, c, i) => { let n = Number(c); if (i % 2) n = n > 4 ? n * 2 - 9 : n * 2; return s + n; }, 0) % 10 === 0;
const isSecret = (text) => SECRET_TEXT.test(text) || (text.match(/\d(?:[ .-]?\d){12,18}/g) || []).some((m) => luhn(m.replace(/\D/g, '')));
const byReading = (a, b) => (Math.abs(a.y - b.y) > 12 ? a.y - b.y : a.x - b.x);

// Os elementos que melhor correspondem ao que foi dito, por ordem de leitura.
function findTargets(elements, target) {
  const q = norm(target).replace(/^(o|a|os|as|the|no|na|em) /, '').replace(/^(botao|link|separador|campo|button|tab) (?:de |do |da )?(?=\S)/, '');
  if (!q) return [];
  const kind = KINDS.find(([re]) => re.test(q));
  if (kind) {
    const list = elements.filter(kind[1]);
    if (!kind[2]) return list.sort(byReading);
    // Cada vídeo conta uma vez, pela sua parte maior (a imagem); botões pequenos que também levam a vídeos não contam.
    const big = new Map(), area = (e) => e.w * e.h;
    for (const e of list) { const u = e.url.replace(/[&#].*$/, ''); if (!big.has(u) || area(e) > area(big.get(u))) big.set(u, e); }
    const all = [...big.values()].sort(byReading), cards = all.filter((e) => area(e) > 8000);
    return cards.length ? cards : all;
  }
  const names = [q, ...(SAME.find((s) => s.includes(q)) || []).filter((s) => s !== q)];
  const words = q.split(' ');
  const score = (e) => Math.max(rate(e.name), e.alt ? rate(e.alt) : 0);
  const rate = (text) => {
    const n = norm(text);
    if (!n) return 0;
    if (n === q) return 5;
    if (names.includes(n)) return 4;
    if (n.startsWith(`${q} `)) return 3;
    if (` ${n} `.includes(` ${q} `)) return 2;
    return words.length > 1 && words.every((w) => ` ${n} `.includes(` ${w} `)) ? 1 : 0;
  };
  const scored = elements.map((e) => [score(e), e]).filter(([s]) => s);
  const best = Math.max(0, ...scored.map(([s]) => s));
  return scored.filter(([s]) => s === best).map(([, e]) => e).sort(byReading);
}

const WEB_FRESH = 5 * 60_000; // durante este tempo, uma ordem sem sítio é para o Chrome do OpenSkydive
function createControl({ helper, browser = null, confirmed, said, saidYes = () => false, waiting = () => false, pointer = () => 'own', findWindow = async () => null, ui, locate = async () => null, clipboard = () => {}, only = 0, own = [process.pid], stopKey = 0, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let mode = null; // null, 'own' (cursor próprio) ou 'real' (rato da pessoa)
  let numbers = null, round = 0; // round: uma ordem interrompida deixa de valer
  let webAt = 0, spot = null; // spot: onde está o cursor próprio
  const granted = new Map();
  const live = (win) => { if (win.round !== round) throw new Error('stopped'); };
  const act = (win, op, args) => { live(win); return helper.call(op, args); };
  const web = (win, fn, ...args) => { live(win); return browser[fn](...args); };
  const fail = (code, text, extra) => ({ error: true, code, text, ...extra });
  const clearNumbers = () => {
    if (!numbers) return;
    clearTimeout(numbers.timer);
    if (numbers.kind === 'web') browser.page('mark', null).catch(() => {}); else ui.numbers(null);
    numbers = null;
  };
  const end = () => { if (!mode) return; mode = null; ui.controlling(false); helper.call('end').catch(() => {}); };
  // O "sim" vale para esta ação até ela ser feita, mesmo que sejam precisas duas perguntas.
  const allow = (kind, key) => {
    const k = `${kind} ${key}`;
    if (granted.get(k) > Date.now()) return true;
    if (!confirmed(kind, key)) return false;
    granted.set(k, Date.now() + 60_000);
    return true;
  };
  // `words` vai para a IA; o nome lido no ecrã (`name`) fica neste PC.
  const ask = (key, name, words = name) => (allow('control', key) ? null : fail('confirmclick', `Not done yet: "${words}" may send, buy or delete something. Ask the user to confirm. If they say yes, call the same tool again with the same values.`, { phrase: name }));

  async function enter({ where, app } = {}) {
    if (!ASKED.test(said()) && !(saidYes() && (numbers || waiting()))) return { stop: fail('notasked', 'Refused: the user did not ask for this in their latest message.') };
    const mine = round;
    if (where === 'openskydive_chrome' && !browser?.open) return { stop: fail('nochrome', 'The OpenSkydive Chrome window is not open. Use open_website first.') };
    if (!mode) { mode = 'own'; ui.controlling('own'); }
    const watch = helper.call('begin', { mouse: false, key: stopKey }); // o Esc para
    watch.catch(() => {});
    const page = async () => {
      webAt = Date.now();
      const i = await browser.page('info');
      return { kind: 'web', id: 'web', x: 0, y: 0, process: 'chrome', ...i, title: `${i.title} ${i.url}`, round: mine };
    };
    if (browser?.open && (where === 'openskydive_chrome' || (!where && !app && Date.now() - webAt < WEB_FRESH))) return { win: await page() };
    let hwnd = 0;
    if (app) { hwnd = await findWindow(String(app)); if (!hwnd) return { stop: fail('nowindow', `No open window matches "${app}".`) }; }
    await watch;
    const win = await helper.call('front', { own, only, hwnd, activate: false });
    if (!win) return { stop: fail('nowindow', 'There is no window open to control.') };
    if (browser?.open && win.pid === browser.pid) return { win: await page() };
    Object.assign(win, { kind: 'app', id: win.hwnd, round: mine });
    if (win.elevated) return { stop: fail('elevated', 'That window runs as administrator, so it cannot be controlled by voice. Tell the user.') };
    if (PRIVATE_WINDOW.test(win.process)) return { stop: fail('private', 'That is a Windows security window. The user has to do it.') };
    webAt = 0;
    return { win };
  }
  // A pessoa escolheu, nas definições, que se use o rato dela: não se pergunta de cada vez. Enviar, comprar e apagar perguntam sempre, e o teclado dela também.
  const borrow = () => pointer() === 'user';
  // Pega no rato, faz e larga logo. Se a pessoa lhe mexer a meio, para. Devolve null se a janela não puder vir à frente.
  async function hands(win, fn, front = true) {
    live(win);
    if (win.kind === 'web') await act(win, 'release', {});
    mode = 'real'; ui.controlling('real');
    await act(win, 'begin', { mouse: true, key: stopKey });
    try {
      const to = front ? await act(win, 'front', win.kind === 'web' ? { own, only: browser.pid, hwnd: 0, activate: true } : { own, only, hwnd: win.hwnd, activate: true }) : win;
      live(win);
      return to ? await fn(to) : null;
    } finally {
      if (win.round === round && mode === 'real') { mode = 'own'; ui.controlling('own'); await helper.call('begin', { mouse: false, key: stopKey }).catch(() => {}); }
    }
  }
  // Leva o rato até lá e vê o que está mesmo por baixo antes de carregar: se entretanto passou a ser um botão de enviar, comprar ou apagar, não carrega.
  const press = (win, el, x, y, { button, double }) => hands(win, async (to) => {
    ui.avoid(x, y);
    const at = { x, y, button, hwnd: to.hwnd, pid: to.pid };
    await act(win, 'click', { ...at, move: true, count: 0 });
    const under = button === 'left' ? await act(win, 'at', {}) : null;
    if (under?.name && RISKY.test(norm(under.name)) && !RISKY.test(norm(`${el.name} ${el.alt || ''}`))) throw new Error('changed');
    await act(win, 'click', { ...at, move: false, count: double ? 2 : 1 });
    return true;
  });
  // Último recurso: o rato e o teclado da pessoa, só depois de ela dizer que sim.
  async function real(win, key, what, fn) {
    if (!allow('real', key)) return fail('confirmreal', 'Not done yet: this program only accepts it with the user\'s real mouse or keyboard, which would interrupt them for a moment. Ask if you may use it. If they say yes, call the same tool again with the same values.', { phrase: what });
    live(win);
    mode = 'real'; ui.controlling('real');
    await helper.call('begin', { mouse: true, key: stopKey });
    await act(win, 'front', { own, only, hwnd: win.hwnd, activate: true });
    const r = await fn();
    granted.clear();
    return r;
  }
  // Os browsers só descrevem a página depois do primeiro pedido: na primeira vez espera até a lista estabilizar.
  const known = new Set();
  async function look(win, found = null) {
    clearNumbers();
    const scan = () => (win.kind === 'web' ? web(win, 'page', 'scan') : act(win, 'elements', { hwnd: win.hwnd }));
    let list = await scan();
    const before = list.length, id = win.kind === 'web' ? win.url : win.hwnd;
    let lifted = false;
    try { for (let i = 0; i < (win.kind === 'app' ? 8 : win.age < 15_000 ? 20 : 3) && (win.kind === 'web' || !known.has(id)); i++) { // um site acabado de abrir ainda se está a montar
      if (win.kind === 'web' && (i || win.age > 5000) && found?.(list)) break;
      // Programas sem páginas web lá dentro respondem logo: não há nada por que esperar.
      if (win.kind === 'app' && list.length <= before) { const w = await helper.call('wake', { hwnd: win.hwnd, way: i % 3 }); if (w === 'none') break; }
      if (win.kind === 'app' && i === 2 && list.length <= before) { lifted = true; await act(win, 'peek', { hwnd: win.hwnd, on: true }); } // tapada por outra janela
      await sleep(300);
      const again = await scan();
      if (again.length === list.length && (found ? found(again) : again.length > before)) { list = again; break; }
      list = again;
    } } finally { if (lifted) await helper.call('peek', { hwnd: win.hwnd, on: false }).catch(() => {}); }
    live(win);
    if (known.size > 500) known.clear();
    known.add(id);
    return list;
  }
  async function showNumbers(win, elements) {
    clearNumbers();
    const items = elements.filter((e) => !e.off).sort(byReading).slice(0, 99);
    if (!items.length) return fail('nothing', 'Nothing clickable was found in this window.');
    numbers = { kind: win.kind, id: win.id, items, timer: setTimeout(clearNumbers, 60_000) };
    numbers.timer.unref?.();
    const marks = items.map(({ x, y, w, h }, i) => ({ n: i + 1, x, y, w, h }));
    if (win.kind === 'web') await web(win, 'page', 'mark', marks); // na própria página: não tapa o que a pessoa está a fazer
    else ui.numbers({ window: win, items: marks });
    end(); // à espera da pessoa: já não está a controlar
    return null;
  }
  // Leva o cursor próprio até lá; é só desenho.
  async function point(win, x, y, press = false) {
    spot = { id: win.id, x, y };
    await ui.cursor(win.kind === 'web' ? { x: win.sx + x, y: win.sy + y, dip: true, press } : { x, y, press });
    live(win);
  }
  const middle = (e) => [Math.round(e.x + e.w / 2), Math.round(e.y + e.h / 2)];

  async function clickOn(win, el, { button, double, key }) {
    const done = (text = 'Clicked') => { clearNumbers(); granted.clear(); return { text, label: el.name || el.type, action: 'click' }; };
    if (win.kind === 'web') {
      let to = { x: middle(el)[0], y: middle(el)[1] };
      if (el.i !== undefined) { to = await web(win, 'page', 'aim', el.i, el.name); if (to.error) return fail(to.error, FRIENDLY[to.error]); }
      clearNumbers();
      if (borrow()) { const p = ui.toScreen({ x: win.sx + to.x, y: win.sy + to.y }); if (await press(win, el, p.x, p.y, { button, double })) { spot = null; return done(); } }
      await point(win, to.x, to.y, true);
      await web(win, 'clickAt', to.x, to.y, button, double ? 2 : 1);
      return done();
    }
    const [x, y] = middle(el);
    if (borrow() && !el.off && await press(win, el, x, y, { button, double })) { spot = null; return done(); }
    await point(win, x, y, true);
    if (button === 'left' && el.i !== undefined) {
      const r = await act(win, 'invoke', { i: el.i, name: el.name, twice: double });
      if (r === 'done') return done();
      if (r === 'field') return done('That field is chosen; type_text will write there.');
    }
    return real(win, key, el.name || ' ', async () => {
      clearNumbers();
      ui.avoid(x, y);
      await act(win, 'click', { x, y, move: true, button, count: double ? 2 : 1, hwnd: win.hwnd, pid: win.pid });
      return done();
    });
  }
  const secretField = (f) => f.password || SECRET_FIELD.test(norm(f.name));

  const impl = {
    async click({ target, which, number, button = 'left', double = false, ...at }) {
      const { stop, win } = await enter(at);
      if (stop) return stop;
      const go = (el, unnamed) => {
        const key = `click ${button} ${double} ${el.name || `${el.x},${el.y}`}`;
        const no = button === 'left' && (RISKY.test(norm(`${el.name} ${el.alt || ''}`)) || (unnamed && !el.name)) ? ask(key, el.name || 'botão / button', number ? `number ${number}` : target ? String(target) : 'this') : null;
        return no || clickOn(win, el, { button, double, key });
      };
      if (number) {
        const el = numbers?.id === win.id ? numbers.items[number - 1] : null;
        return el ? go(el, true) : fail('nonumber', 'That number is not on screen. Use show_numbers first.');
      }
      if (!target) {
        // "clica aqui": onde está o cursor próprio; senão, onde a pessoa tem o rato.
        let p = !borrow() && spot?.id === win.id ? spot : win.kind === 'app' ? ui.mouse() : null;
        if (borrow() && win.kind === 'web') { const m = ui.fromScreen(ui.mouse()), x = Math.round(m.x - win.sx), y = Math.round(m.y - win.sy); if (x >= 0 && y >= 0 && x < win.w && y < win.h) p = { x, y }; }
        if (!p) return fail('notarget', 'Ask the user what to click.');
        if (win.kind === 'web') return go({ name: (await web(win, 'page', 'at', p.x, p.y)).name, type: 'Point', x: p.x, y: p.y, w: 0, h: 0 }, false);
        const under = (await look(win)).filter((e) => p.x >= e.x && p.x < e.x + e.w && p.y >= e.y && p.y < e.y + e.h).sort((a, b) => a.w * a.h - b.w * b.h)[0];
        return go(under || { name: '', type: 'Point', x: p.x, y: p.y, w: 0, h: 0 }, false);
      }
      const elements = await look(win, (l) => findTargets(l, String(target)).length >= (which || 1));
      const all = findTargets(elements, String(target)), seen = all.filter((e) => !e.off);
      const hits = seen.length >= (which || 1) ? seen : all;
      const el = which ? hits[which - 1] : hits.length === 1 ? hits[0] : null;
      if (el) return go(el);
      if (!hits.length) {
        const at = await locate({ win, target: String(target), shot: () => (win.kind === 'web' ? web(win, 'shot') : act(win, 'shot', { target: win })) });
        live(win);
        if (at) {
          await showNumbers(win, [{ name: String(target), type: 'Image', x: at.x - 10, y: at.y - 10, w: 20, h: 20 }]);
          return fail('pick', 'The place it probably is now has the number 1. Ask the user if that is right; if so, call click with number 1.');
        }
      }
      const none = await showNumbers(win, seen.length > 1 ? seen : elements);
      return none || fail('pick', hits.length > 1 ? `There are ${hits.length} matches. They now have numbers on screen. Ask the user which number.` : 'Not found by name. Everything clickable now has a number on screen. Ask the user which number.');
    },
    async show_numbers(at = {}) {
      const { stop, win } = await enter(at);
      return stop || (await showNumbers(win, await look(win))) || { text: 'Numbers are on screen. Ask the user which one.', label: ' ' };
    },
    async type_text({ text, ...at }) {
      const clean = String(text ?? '').replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, ' ').slice(0, 2000);
      if (!clean) return fail('empty', 'Nothing to type');
      if (isSecret(clean) || isSecret(said())) return fail('secret', 'Refused: passwords and card numbers are never typed by voice. The user has to type it.');
      const { stop, win } = await enter(at);
      if (stop) return stop;
      let f = win.kind === 'web' ? await web(win, 'page', 'focus') : await act(win, 'field', { pid: win.pid });
      if (win.kind === 'app' && !f.editable && !f.password) {
        const docs = (await look(win)).filter((e) => e.type === 'Document'); // só há uma área de texto: é essa
        if (docs.length === 1) { await point(win, ...middle(docs[0])); await act(win, 'invoke', { i: docs[0].i, name: docs[0].name, twice: false }); f = await act(win, 'field', { pid: win.pid }); }
      }
      if (secretField(f)) return fail('secret', 'Refused: the cursor is in a password or card field. The user has to type it.');
      // Sem saber onde está o cursor, podia ser uma palavra-passe.
      if (!f.known || !f.editable) return fail('nofield', 'The cursor is not in a text field. Click the field first.');
      clearNumbers();
      const ok = { text: 'Typed it. Enter was not pressed.', label: clean.length > 60 ? `${clean.slice(0, 60)}…` : clean };
      if (win.kind === 'web') {
        for (const [i, line] of clean.split('\n').entries()) {
          if (i) await web(win, f.many ? 'key' : 'insert', f.many ? 'newline' : ' ');
          for (let k = 0; k < line.length; k += 40) await web(win, 'insert', line.slice(k, k + 40));
        }
        return ok;
      }
      if (await act(win, 'write', { text: clean }) === 'done') return ok;
      return real(win, `type ${clean}`, clean.slice(0, 40), async () => {
        await act(win, 'focus-field', {});
        const g = await act(win, 'focus', {});
        if (secretField(g) || !g.known || !g.editable) return fail('nofield', 'The cursor is not in a text field. Click the field first.');
        await act(win, 'type', { text: clean, hwnd: win.hwnd, pid: win.pid });
        return ok;
      });
    },
    async press_key({ key, times = 1, ...at }) {
      if (!Object.hasOwn(KEYS, key)) return fail('badkey', 'That key is not available');
      const { stop, win } = await enter(at);
      if (stop) return stop;
      const isWeb = win.kind === 'web';
      if (isWeb && !browser.canPress(key)) return fail('badkey', 'That key is not available in the OpenSkydive Chrome');
      const f = isWeb ? await web(win, 'page', 'focus') : await act(win, 'field', { pid: win.pid });
      if (key === 'paste' && !f.known) return fail('nofield', 'The cursor is not in a text field. Click the field first.');
      if (['paste', 'copy', 'cut'].includes(key) && secretField(f)) return fail('secret', 'Refused: the cursor is in a password or card field.');
      const place = `${win.process} ${win.title}`;
      const searching = f.editable && SEARCH.test(norm(f.name)) && !SHELL.test(win.process) && !RISKY.test(norm(f.submit || ''));
      const risky = key === 'enter' ? !searching && ((f.editable && CHAT.test(place)) || SHELL.test(win.process) || RISKY.test(norm(`${f.name} ${f.submit || ''}`)) || !/enter|return|entra/i.test(said()) || (isWeb && !f.known))
        : key === 'space' ? !f.editable && RISKY.test(norm(f.name)) : key === 'delete' ? !f.editable : false;
      const id = `key ${key}`;
      if (risky) { const no = ask(id, key === 'enter' ? 'Enter' : key); if (no) return no; }
      const n = risky ? 1 : Math.max(1, Math.min(30, Math.trunc(times) || 1));
      const ok = () => { granted.clear(); return { text: `Pressed ${key}`, label: key }; };
      if (isWeb) { for (let k = 0; k < n; k++) await web(win, 'key', key); return ok(); }
      if (['delete_last_word', 'select_all', 'copy'].includes(key) && f.known && f.editable) {
        let r;
        for (let k = 0; k < (key === 'delete_last_word' ? n : 1); k++) r = [await act(win, 'edit', { what: key })].flat();
        if (r[0] === 'empty') return fail('noselection', 'Nothing is selected to copy.');
        if (r[0] === 'done') { if (key === 'copy') clipboard(r[1]); return ok(); }
      }
      return real(win, id, key, async () => {
        const g = await act(win, 'focus', {});
        if (['paste', 'copy', 'cut'].includes(key) && (secretField(g) || !g.known)) return fail('secret', 'Refused: the cursor may be in a password or card field.');
        await act(win, 'press', { keys: KEYS[key], times: n, hwnd: win.hwnd, pid: win.pid });
        return ok();
      });
    },
    async move_mouse({ direction, pixels = 120, ...at }) {
      const d = { left: [-1, 0], right: [1, 0], up: [0, -1], down: [0, 1] }[direction];
      if (!d) return fail('badkey', 'Unknown direction');
      const { stop, win } = await enter(at);
      if (stop) return stop;
      const n = Math.max(5, Math.min(1500, Math.trunc(pixels) || 120));
      if (borrow()) { await hands(win, () => act(win, 'move', { dx: d[0] * n, dy: d[1] * n }), false); return { text: 'Moved the mouse', label: ' ' }; }
      const from = spot?.id === win.id ? spot : { x: win.x + win.w / 2, y: win.y + win.h / 2 };
      const keep = (v, a, size) => Math.round(Math.max(a + 2, Math.min(a + size - 3, v)));
      const x = keep(from.x + d[0] * n, win.x, win.w), y = keep(from.y + d[1] * n, win.y, win.h);
      await point(win, x, y);
      if (win.kind === 'web') await web(win, 'mouse', 'mouseMoved', x, y);
      return { text: 'Moved your own pointer', label: ' ' };
    },
    async scroll({ direction, amount = 'page', ...at }) {
      const { stop, win } = await enter(at);
      if (stop) return stop;
      clearNumbers();
      const ok = { text: 'Scrolled', label: ' ' }, n = { little: 2, page: 6, end: 60 }[amount] || 6;
      const wheel = { notches: direction === 'up' || direction === 'right' ? n : -n, sideways: direction === 'left' || direction === 'right' };
      if (borrow() && await hands(win, async (to) => { await act(win, 'scroll', { ...wheel, target: to }); return true; })) return ok;
      if (win.kind === 'web') {
        const k = { little: 0.3, page: 0.85, end: 1 }[amount] || 0.85;
        await web(win, 'page', 'scroll', { left: -k, right: k }[direction] || 0, { up: -k, down: k }[direction] || 0, amount === 'end');
        return ok;
      }
      if (await act(win, 'scroll-ui', { hwnd: win.hwnd, direction, amount }) === 'done') return ok;
      return real(win, `scroll ${direction} ${amount}`, 'scroll', async () => {
        await act(win, 'scroll', { ...wheel, target: win });
        return ok;
      });
    },
  };
  const FRIENDLY = { stopped: 'The user stopped it. Do nothing else.', covered: 'Something is covering that place.', notfront: 'The window changed meanwhile, so nothing more was done.', changed: 'The page or window changed meanwhile, so nothing was clicked. Try again.', blocked: 'Windows blocked it.', closed: 'The OpenSkydive Chrome window was closed.', slow: 'The page is not answering.', dialog: 'The page is showing a message box. The user has to answer it in the OpenSkydive Chrome window.' };
  for (const [name, fn] of Object.entries(impl)) impl[name] = async (input = {}) => { try { return await fn(input); } catch (e) { if (FRIENDLY[e.message]) return fail(e.message, FRIENDLY[e.message]); throw e; } };

  return {
    impl,
    get active() { return !!mode; },
    get hasNumbers() { return !!numbers; },
    // Abre um site no Chrome próprio; devolve false se não houver Chrome.
    async openSite(url) {
      if (!browser?.available) return false;
      const mine = round;
      if (!mode) { mode = 'own'; ui.controlling('own'); }
      helper.call('begin', { mouse: false, key: stopKey }).catch(() => {});
      clearNumbers(); spot = null;
      await browser.openUrl(url);
      if (mine !== round) throw new Error('stopped');
      webAt = Date.now();
      return true;
    },
    // Abre os resultados e passa ao primeiro vídeo, no mesmo separador.
    async playVideo(url, query) {
      if (!await this.openSite(url)) return null;
      const win = { kind: 'web', id: 'web', x: 0, y: 0, process: 'chrome', ...await browser.page('info'), round };
      const list = await look(win, (l) => findTargets(l, 'video').length > 0);
      const asks = list.some((e) => /^(rejeitar tudo|reject all|recusar tudo)$/.test(norm(e.name)));
      const videos = findTargets(list, 'video').filter((e) => /^https:\/\/(www\.)?youtube\.com\/(watch|shorts)/.test(e.url));
      const v = videos.find((e) => !/[?&]list=/.test(e.url)) || videos[0]; // um vídeo, e não uma lista misturada
      if (!v) return { text: `Opened YouTube results for ${query} in your own Chrome window, but no video could be read yet.${asks ? ' A cookie notice is showing: ask the user if you should click "Rejeitar tudo".' : ''}`, label: query, action: 'show_search_results' };
      await web(win, 'go', v.url);
      webAt = Date.now(); spot = null;
      return { text: `Opened the first YouTube video for ${query} in your own Chrome window.${asks ? ' YouTube is showing a cookie notice over it: ask the user if you should click "Rejeitar tudo".' : ''}`, label: query, cookies: asks };
    },
    revoke() { granted.clear(); }, // disse que não
    usedApp() { webAt = 0; }, // abriu um programa: as ordens seguintes são para ele
    // Fim normal de um pedido: os números ficam à espera da escolha.
    end,
    // Paragem imediata. Uma frase nova não apaga os números (pode ser a resposta); "para" apaga.
    stop(all) { round++; if (all) { clearNumbers(); granted.clear(); } if (!mode) return false; mode = null; ui.controlling(false); helper.stop(); return true; },
    clearNumbers,
  };
}
module.exports = { createControl, controlDefinitions, findTargets, isSecret, KEYS };
