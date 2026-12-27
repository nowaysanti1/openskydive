'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { createTools } = require('../src/tools');
const { findTargets, isSecret } = require('../src/control');
const { readPoint } = require('../src/vision');
const { parseCommands } = require('../src/commands');
const { Conversation } = require('../src/conversation');
const { isStop } = require('../src/text');
const el = (name, type = 'Button', o = {}) => ({ name, type, i: 0, url: '', x: 0, y: 0, w: 20, h: 20, password: false, ...o });

function setup(over = {}) {
  const calls = [], shown = [], on = [];
  const s = { win: { hwnd: 1, pid: 2, process: 'app', title: 'App', elevated: false, x: 0, y: 0, w: 100, h: 100 }, focus: { known: true, password: false, editable: true, name: '', type: 'Edit' }, elements: [], ...over };
  const helper = { stopped: 0, stop() { this.stopped++; }, call: async (op, a) => { calls.push([op, a]); return { front: s.win && { ...s.win }, elements: s.elements, focus: s.focus, field: s.focus, invoke: s.invoke || 'done', write: s.write || 'done', edit: ['unsupported'], 'scroll-ui': s.scrollui || 'done', shot: 'x', at: { name: s.under || '' } }[op] ?? true; } };
  const t = createTools({ helper: {}, onAction() {}, controlDeps: { helper, sleep: async () => {}, locate: s.locate, browser: s.browser, pointer: () => s.pointer || 'own', clipboard() {}, ui: { cursor: async (p) => { s.cursor = p; }, mouse: () => s.mouse || { x: 5, y: 5 }, toScreen: (p) => ({ x: p.x * 2, y: p.y * 2 }), fromScreen: (p) => ({ x: p.x / 2, y: p.y / 2 }), numbers: (d) => shown.push(d), controlling: (v) => on.push(v), avoid() {} } } });
  const did = (op) => calls.filter((c) => c[0] === op).length;
  return { s, t, calls, shown, on, did, helper, run: async (said, name, input = {}) => { if (said) t.beginTurn(said); const r = await t.runTool(name, input); return r.code || r.text; } };
}
test('procura alvos: nome exato, sinónimos, segundo vídeo e ordem de leitura', () => {
  const v = (id, y) => el(`Vídeo ${id}`, 'Hyperlink', { url: `https://y.com/watch?v=${id}&t=1`, y });
  const list = [v('b', 200), v('a', 100), v('a', 120), el('Enviar mensagem'), el('Sign in'), el('Entrar com Google')];
  assert.equal(findTargets(list, 'o vídeo')[1].name, 'Vídeo b');
  assert.deepEqual(findTargets(list, 'Entrar').map((e) => e.name), ['Sign in']);
  assert.deepEqual(findTargets(list, 'botão enviar').map((e) => e.name), ['Enviar mensagem']);
  assert.deepEqual(findTargets(list, 'xyz'), []);
});
test('clica sozinho no que é inofensivo e pergunta antes de enviar, comprar ou apagar', async () => {
  const { run, did, on, t } = setup({ elements: [el('Entrar'), el('Enviar'), el('Comprar agora'), el('Eliminar')] });
  assert.equal(await run('clica em Entrar', 'click', { target: 'Entrar' }), 'Clicked');
  for (const n of ['Enviar', 'Comprar agora', 'Eliminar']) assert.equal(await run(`clica em ${n}`, 'click', { target: n }), 'confirmclick');
  assert.equal(did('invoke'), 1); assert.equal(did('click'), 0);
  assert.equal(await run(null, 'click', { target: 'Eliminar' }), 'confirmclick'); // a IA não confirma por si
  assert.equal(await run('não', 'click', { target: 'Eliminar' }), 'notasked');
  await run('clica em Enviar', 'click', { target: 'Enviar' });
  assert.equal(await run('sim', 'click', { target: 'Enviar' }), 'Clicked');
  t.endTurn(); assert.equal(on[0], 'own'); assert.equal(on.at(-1), false);
});
test('nunca escreve palavras-passe nem cartões', async () => {
  const a = setup({ focus: { known: true, password: true, editable: true, name: '' } });
  assert.equal(await a.run('escreve gato', 'type_text', { text: 'gato' }), 'secret');
  assert.equal(await a.run('cola isto', 'press_key', { key: 'paste' }), 'secret');
  const b = setup({ focus: { known: true, password: false, editable: true, name: 'Número do cartão' } });
  assert.equal(await b.run('escreve 1234', 'type_text', { text: '1234' }), 'secret');
  const c = setup();
  assert.equal(await c.run('escreve 4111 1111 1111 1111', 'type_text', { text: '4111 1111 1111 1111' }), 'secret');
  assert.equal(await c.run('escreve a minha password é gato', 'type_text', { text: 'gato' }), 'secret');
  assert.equal(await c.run('escreve olá', 'type_text', { text: 'olá' }), 'Typed it. Enter was not pressed.');
  assert.equal(a.did('write') + b.did('write') + a.did('type') + a.did('press'), 0); assert.ok(!isSecret('liga 912345678'));
});
test('Enter pergunta onde envia ou executa; administrador e segurança do Windows ficam de fora', async () => {
  const w = (process, o) => ({ hwnd: 1, pid: 2, process, title: '', elevated: false, ...o });
  assert.equal(await setup({ win: w('WhatsApp') }).run('carrega em Enter', 'press_key', { key: 'enter' }), 'confirmclick');
  assert.equal(await setup({ win: w('cmd') }).run('carrega em Enter', 'press_key', { key: 'enter' }), 'confirmclick');
  assert.equal(await setup({ win: w('notepad') }).run('carrega em Enter', 'press_key', { key: 'enter' }), 'confirmreal');
  assert.equal(await setup({ win: w('notepad') }).run('escreve olá', 'press_key', { key: 'enter' }), 'confirmclick');
  assert.equal(await setup({ win: w('chrome'), focus: { known: true, editable: true, name: 'Pesquisar' } }).run('escreve gatos', 'press_key', { key: 'enter' }), 'confirmreal');
  assert.equal(await setup({ win: w('explorer'), focus: { known: true, editable: false, name: 'foto.jpg' } }).run('carrega em delete', 'press_key', { key: 'delete' }), 'confirmclick');
  const up = setup({ win: w('cmd', { elevated: true }) }); assert.equal(await up.run('escreve dir', 'type_text', { text: 'dir' }), 'elevated'); assert.equal(up.did('write'), 0);
  assert.equal(await setup({ win: w('CredentialUIBroker') }).run('clica em OK', 'click', { target: 'OK' }), 'private');
});
test('sem pedido da pessoa, nada mexe', async () => {
  const { run, calls, on } = setup({ elements: [el('Entrar')] });
  assert.equal(await run('que tempo faz hoje em Lisboa', 'click', { target: 'Entrar' }), 'notasked');
  assert.deepEqual([calls.length, on.length], [0, 0]);
});
test('números: vários iguais ou nada encontrado; imagem só marca o sítio e espera pelo sim', async () => {
  const a = setup({ elements: [el('Cancelar', 'Button', { y: 50 }), el('Cancelar'), el('Outro')] });
  assert.equal(await a.run('clica em Cancelar', 'click', { target: 'Cancelar' }), 'pick');
  assert.equal(a.shown.at(-1).items.length, 2);
  a.t.endTurn(); assert.equal(await a.run('dois', 'click', { number: 2 }), 'Clicked'); assert.equal(a.s.cursor.y, 60); assert.equal(a.shown.at(-1), null);
  assert.equal(await a.run('dois', 'click', { number: 2 }), 'nonumber');
  const b = setup({ elements: [el('Outro')], locate: async () => ({ x: 70, y: 30 }) });
  assert.equal(await b.run('clica no foguetão', 'click', { target: 'foguetão' }), 'pick'); assert.equal(b.did('invoke'), 0);
  assert.equal(await b.run('sim', 'click', { number: 1 }), 'confirmreal');
  assert.deepEqual(readPoint('x {"x": 500, "y": 250}'), { x: 0.5, y: 0.25 }); assert.equal(readPoint('{"x": null, "y": null}'), null); assert.equal(readPoint('{"x": 5000, "y": 1}'), null);
});
test('"para" larga logo o rato, sem passar pela IA', async () => {
  let asked = 0, cancelled = 0;
  const c = new Conversation({ settings: () => ({ language: 'pt', chat: {} }), provider: () => ({ async *chat({ signal }) { asked++; await new Promise((r) => signal.addEventListener('abort', r)); } }),
    tools: { definitions: [], cancel: () => cancelled++ }, transcribe: async () => 'Para!', synthesize: async () => null, emit() {} });
  const p = c.onText('desce a página'); await new Promise((r) => setTimeout(r, 5));
  cancelled = 0; c.onSpeechStart(); await c.onUtterance(new Float32Array(1)); await p;
  assert.equal(asked, 1); assert.ok(cancelled >= 1); assert.equal(c.busy, false);
  assert.ok(isStop('Pára.') && isStop('stop') && !isStop('para que serve isto?'));
  const s = setup({ elements: [el('Entrar')] }); await s.run('clica em Entrar', 'click', { target: 'Entrar' }); s.t.cancel(); assert.equal(s.helper.stopped, 1); assert.equal(s.on.at(-1), false);
});
test('ordens locais de rato e teclado', () => {
  const p = (s) => parseCommands(s)?.[0];
  assert.deepEqual(p('Escreve: olá, tudo bem? E abre a porta.'), { name: 'type_text', input: { text: 'olá, tudo bem? E abre a porta.' } });
  assert.deepEqual(p('clica no segundo vídeo').input, { which: 2, target: 'video' });
  assert.deepEqual(p('sobe até ao início').input, { direction: 'up', amount: 'end' });
  assert.equal(p('sobe o volume').name, 'media_control'); assert.equal(p('apaga a última palavra').input.key, 'delete_last_word'); assert.equal(p('três').input.number, 3);
});
test('uma ordem interrompida nunca chega a clicar; os números esperam pela resposta', async () => {
  const a = setup({ elements: [el('Entrar')] });
  a.t.beginTurn('clica em Entrar');
  const old = a.t.runTool('click', { target: 'Entrar' });
  while (!a.did('elements')) await Promise.resolve();
  a.t.cancel(); await a.run('clica em Entrar', 'move_mouse', { direction: 'left' }); // ordem nova já em curso
  assert.equal((await old).code, 'stopped'); assert.equal(a.did('click') + a.did('invoke'), 0);
  const b = setup({ elements: [el('Cancelar'), el('Cancelar', 'Button', { y: 50 })] });
  await b.run('clica em Cancelar', 'click', { target: 'Cancelar' }); assert.equal(b.on.at(-1), false);
  b.t.cancel(); assert.equal(b.t.control.hasNumbers, true);
  b.t.cancel(true); assert.equal(b.t.control.hasNumbers, false);
});
test('cursor desconhecido: não escreve às cegas; o nome no ecrã não segue para a IA', async () => {
  const a = setup({ focus: { known: false, password: false, editable: false, name: '' } });
  assert.equal(await a.run('escreve olá', 'type_text', { text: 'olá' }), 'nofield'); assert.equal(await a.run('cola isto', 'press_key', { key: 'paste' }), 'nofield'); assert.equal(a.did('type') + a.did('press'), 0);
  const b = setup({ elements: [el('Enviar para Fulano')] });
  b.t.beginTurn('clica em Enviar'); const r = await b.t.runTool('click', { target: 'Enviar' });
  assert.equal(r.code, 'confirmclick'); assert.ok(!r.text.includes('Fulano')); assert.ok(r.phrase.includes('Fulano'));
});
const fakeBrowser = (o = {}) => { const did = []; return { did, available: true, open: true, pid: 77, canPress: () => true,
  async page(fn, ...a) { did.push([fn, ...a]); return { info: { title: 'T', url: 'https://x.pt/', w: 900, h: 600, sx: 10, sy: 90 }, scan: o.elements || [], aim: o.aim || { x: 50, y: 40 }, focus: o.focus || { known: true, editable: true, password: false, name: 'Pesquisar' }, at: { name: '' } }[fn]; },
  async openUrl(u) { did.push(['open', u]); }, async clickAt(...a) { did.push(['click', ...a]); }, async insert(t) { did.push(['insert', t]); }, async key(k) { did.push(['key', k]); }, async mouse() {}, count(n) { return did.filter((d) => d[0] === n).length; } }; };
test('o rato da pessoa só é usado depois de um sim, e uma ação que envia pergunta as duas coisas', async () => {
  const a = setup({ elements: [el('Mapa')], invoke: 'unsupported' });
  assert.equal(await a.run('clica em Mapa', 'click', { target: 'Mapa' }), 'confirmreal'); assert.equal(await a.run(null, 'click', { target: 'Mapa' }), 'confirmreal');
  assert.equal(a.did('click'), 0); assert.ok(!a.on.includes('real')); assert.ok(a.calls.every(([op, x]) => op !== 'front' || !x.activate) && a.calls.every(([op, x]) => op !== 'begin' || !x.mouse));
  assert.equal(await a.run('sim', 'click', { target: 'Mapa' }), 'Clicked'); assert.equal(a.did('click'), 1); assert.ok(a.on.includes('real'));
  assert.equal(await a.run('clica em Mapa', 'click', { target: 'Mapa' }), 'confirmreal'); // cada vez volta a perguntar
  const b = setup({ elements: [el('Enviar')], invoke: 'unsupported' });
  assert.equal(await b.run('clica em Enviar', 'click', { target: 'Enviar' }), 'confirmclick'); assert.equal(await b.run('sim', 'click', { target: 'Enviar' }), 'confirmreal');
  assert.equal(await b.run('não', 'click', { target: 'Enviar' }), 'notasked'); assert.equal(b.did('click'), 0);
  const c = setup({ write: 'unsupported' }); assert.equal(await c.run('escreve olá', 'type_text', { text: 'olá' }), 'confirmreal'); assert.equal(c.did('type'), 0);
});
test('Chrome próprio: abre, clica, escreve e protege, sem tocar na janela da pessoa', async () => {
  const browser = fakeBrowser({ elements: [el('Vídeo', 'Hyperlink', { i: 0, url: 'https://y.com/watch?v=1' }), el('Comprar', 'Button', { i: 1 })] });
  const a = setup({ browser });
  assert.match(await a.run('abre o YouTube no Chrome', 'open_website', { url: 'https://www.youtube.com/', browser: 'chrome' }), /your own Chrome/);
  assert.equal(await a.run('clica no primeiro vídeo', 'click', { target: 'vídeo', which: 1 }), 'Clicked'); assert.deepEqual(browser.did.find((d) => d[0] === 'click').slice(0, 3), ['click', 50, 40]); assert.deepEqual(a.s.cursor, { x: 60, y: 130, dip: true, press: true });
  assert.equal(await a.run('clica em Comprar', 'click', { target: 'Comprar' }), 'confirmclick');
  assert.equal(await a.run('escreve gatos', 'type_text', { text: 'gatos' }), 'Typed it. Enter was not pressed.'); assert.equal(await a.run('carrega em Enter', 'press_key', { key: 'enter' }), 'Pressed enter');
  assert.equal(a.did('front') + a.did('invoke') + a.did('write') + a.did('click'), 0); assert.ok(!a.on.includes('real'));
  assert.equal(await a.run('escreve olá nesta janela', 'type_text', { text: 'olá', where: 'user_window' }), 'Typed it. Enter was not pressed.'); assert.equal(a.did('write'), 1);
  const p = setup({ browser: fakeBrowser({ focus: { known: true, editable: true, password: true, name: '' } }) }); await p.run('abre x.pt', 'open_website', { url: 'x.pt' });
  assert.equal(await p.run('escreve gato', 'type_text', { text: 'gato' }), 'secret');
  const f = setup({ browser: fakeBrowser({ focus: { known: false, editable: false, password: false, name: '' } }) }); await f.run('abre x.pt', 'open_website', { url: 'x.pt' });
  assert.equal(await f.run('escreve 12', 'type_text', { text: '12' }), 'nofield'); // campo dentro de outra página, como os de pagamento
  const s = setup({ browser: fakeBrowser({ focus: { known: true, editable: true, password: false, name: 'Pesquisar', submit: 'Comprar já' } }) }); await s.run('abre x.pt', 'open_website', { url: 'x.pt' });
  assert.equal(await s.run('carrega em Enter', 'press_key', { key: 'enter' }), 'confirmclick'); // Enter ia carregar em Comprar
});
test('nome e cumprimento chegam a todas as IAs', () => {
  const { systemPrompt } = require('../src/conversation');
  assert.ok(systemPrompt('pt', 'Rui', ' X1').includes('Rui') && systemPrompt('pt', 'Rui', ' X1').includes('X1'));
});
test('conta os vídeos como uma pessoa: pelas imagens', () => {
  const v = (name, id, x, y, w, h) => el(name, 'Hyperlink', { url: `https://y.com/watch?v=${id}`, x, y, w, h });
  const l = [v('Mix', 'a', 465, 218, 85, 40), v('Imagem A', 'a', 120, 286, 365, 205), v('Imagem B', 'b', 501, 286, 365, 205), v('Título B', 'b', 501, 500, 200, 20), v('Imagem C', 'c', 96, 637, 389, 219)];
  assert.deepEqual(findTargets(l, 'vídeo').map((e) => e.name), ['Imagem A', 'Imagem B', 'Imagem C']);
  assert.equal(findTargets([el('Rejeitar tudo', 'Button', { alt: 'Rejeitar a utilização de cookies' })], 'rejeitar tudo').length, 1);
});

test('o rato da pessoa: usa-o sem perguntar de cada vez, larga-o logo, e volta ao cursor próprio quando se muda', async () => {
  const s = setup({ pointer: 'user', elements: [el('Entrar', 'Button', { x: 40, y: 60 }), el('Longe', 'Button', { off: true })] }), { run, did, calls, on } = s;
  assert.equal(await run('clica em Entrar', 'click', { target: 'Entrar' }), 'Clicked'); assert.equal(did('invoke'), 0); assert.equal(s.s.cursor, undefined, 'o cursor dele não aparece');
  const clicks = calls.filter((c) => c[0] === 'click').map((c) => c[1]); assert.deepEqual(clicks.map((c) => [c.x, c.y, c.move, c.count]), [[50, 70, true, 0], [50, 70, false, 1]]); assert.ok(calls.some((c) => c[0] === 'front' && c[1].activate));
  assert.deepEqual(calls.filter((c) => c[0] === 'begin').map((c) => c[1].mouse), [false, true, false], 'no fim deixa de vigiar o rato'); assert.deepEqual(on, ['own', 'real', 'own']);
  assert.equal(await run('clica com o direito em Entrar', 'click', { target: 'Entrar', button: 'right' }), 'Clicked'); assert.equal(await run('mexe o rato para a direita', 'move_mouse', { direction: 'right', pixels: 40 }), 'Moved the mouse'); assert.deepEqual(calls.find((c) => c[0] === 'move')[1], { dx: 40, dy: 0 });
  assert.equal(await run('desce a página', 'scroll', { direction: 'down' }), 'Scrolled'); assert.equal(calls.find((c) => c[0] === 'scroll')[1].notches, -6); assert.equal(did('scroll-ui'), 0); assert.equal(await run('clica em Longe', 'click', { target: 'Longe' }), 'Clicked'); assert.equal(did('invoke'), 1, 'o que está fora da vista não se alcança com o rato');
  s.s.pointer = 'own'; const n = did('click'); await run('clica em Entrar', 'click', { target: 'Entrar' }); assert.equal(did('click'), n); assert.equal(did('invoke'), 2);
});
test('o rato da pessoa: enviar, comprar e apagar perguntam sempre, e o teclado também', async () => {
  const { run, did, s } = setup({ pointer: 'user', elements: [el('Enviar'), el('Entrar')], write: 'unsupported' });
  assert.equal(await run('clica em Enviar', 'click', { target: 'Enviar' }), 'confirmclick'); assert.equal(did('click'), 0); assert.equal(await run('sim', 'click', { target: 'Enviar' }), 'Clicked');
  assert.equal(await run('duplo clique em Entrar', 'click', { target: 'Entrar', double: true }), 'Clicked', '“clique” também é um pedido');
  const n = did('click'); s.under = 'Comprar agora'; assert.equal(await run('clica em Entrar', 'click', { target: 'Entrar' }), 'changed', 'apareceu outra coisa por baixo do rato'); assert.equal(did('click'), n + 1, 'só lá foi, não carregou');
  assert.equal(await run('escreve olá', 'type_text', { text: 'olá' }), 'confirmreal'); assert.equal(did('type'), 0); assert.equal(await run('que horas são', 'click', { target: 'Entrar' }), 'notasked');
});
test('o rato da pessoa: se ela lhe mexer, para e não o volta a agarrar', async () => {
  const s = setup({ pointer: 'user', elements: [el('Entrar')] }), call = s.helper.call; s.helper.call = async (op, a) => { if (op === 'click') { s.calls.push([op, a]); s.t.cancel(); throw new Error('stopped'); } return call(op, a); };
  assert.equal(await s.run('clica em Entrar', 'click', { target: 'Entrar' }), 'stopped'); assert.equal(s.did('click'), 1); assert.equal(s.calls.at(-1)[0], 'click'); assert.equal(s.helper.stopped, 1); assert.equal(s.on.at(-1), false);
});
test('o rato da pessoa no Chrome do OpenSkydive: passa a posição da página para a do ecrã', async () => {
  const done = [], browser = { open: true, available: true, pid: 77, openUrl: async () => {}, clickAt: async () => done.push('chrome'), page: async (op) => ({ info: { title: 'S', url: 'https://x.pt', age: 9e5, sx: 100, sy: 50, w: 800, h: 600 }, scan: [el('Entrar', 'Button', { i: 3 })], aim: { x: 10, y: 20 }, at: { name: 'Entrar' } })[op] };
  const s = setup({ pointer: 'user', browser, mouse: { x: 220, y: 140 } }); s.t.beginTurn('clica em Entrar'); const at = { where: 'openskydive_chrome' };
  assert.equal(await s.run('clica em Entrar', 'click', { target: 'Entrar', ...at }), 'Clicked'); assert.equal(done.length, 0); const c = s.calls.find((x) => x[0] === 'click')[1]; assert.deepEqual([c.x, c.y], [220, 140]); assert.equal(s.calls.find((x) => x[0] === 'front')[1].only, 77); assert.ok(s.did('release'));
  assert.equal(await s.run('clica aqui', 'click', at), 'Clicked'); s.s.mouse = { x: 0, y: 0 }; assert.equal(await s.run('clica aqui', 'click', at), 'notarget'); s.s.win = false; assert.equal(await s.run('clica em Entrar', 'click', { target: 'Entrar', ...at }), 'Clicked'); assert.equal(done.length, 1, 'minimizado: usa o cursor próprio');
});
