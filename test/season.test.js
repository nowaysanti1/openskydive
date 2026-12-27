'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { SEASONS, easter, partyAt, withParty, partyGreeting, daysToChristmas, feastAnswer } = require('../ui/season');
const { palette, contrast } = require('../ui/colors');
const { cleanName, sayName } = require('../src/identity');
const { Memory } = require('../src/memory');
const { createTools } = require('../src/tools');
const { Conversation } = require('../src/conversation');
const d = (y, m, day, h = 12, min = 0, s = 0) => new Date(y, m - 1, day, h, min, s);

test('o tema de Natal vai de 1 de dezembro às 00:00 ao fim de 31, todos os anos', () => {
  const on = (x, o) => !!partyAt(x, o)?.on;
  for (const y of [2026, 2027, 2031]) {
    assert.ok(!on(d(y, 11, 30, 23, 59, 59))); assert.ok(on(d(y, 12, 1, 0)));
    for (const x of [24, 25]) assert.ok(on(d(y, 12, x)));
    assert.ok(on(d(y, 12, 31, 23, 59, 59))); assert.ok(!on(d(y + 1, 1, 1, 0)));
  }
  assert.equal(partyAt(d(2026, 12, 25), { season: 'never' }), null);
});
test('Páscoa certa em muitos anos, e o tema de duas semanas antes até segunda-feira', () => {
  for (const [y, m, x] of [[2024, 3, 31], [2025, 4, 20], [2026, 4, 5], [2027, 3, 28], [2028, 4, 16], [2030, 4, 21], [2035, 3, 25], [2038, 4, 25], [2049, 4, 18], [2076, 4, 19], [2100, 3, 28]]) assert.deepEqual([easter(y).getFullYear(), easter(y).getMonth() + 1, easter(y).getDate()], [y, m, x]);
  const id = (x) => partyAt(x)?.id;
  assert.equal(id(d(2027, 3, 13, 23, 59, 59)), undefined); assert.equal(id(d(2027, 3, 14, 0)), 'easter'); assert.equal(id(d(2027, 3, 29, 23, 59, 59)), 'easter'); assert.equal(id(d(2027, 3, 30, 0)), undefined);
});
test('Halloween de 1 a 31 de outubro, e nunca duas festas ao mesmo tempo', () => {
  const id = (x) => partyAt(x)?.id;
  assert.equal(id(d(2027, 9, 30, 23, 59, 59)), undefined); assert.equal(id(d(2027, 10, 1, 0)), 'halloween'); assert.equal(id(d(2027, 10, 31, 23, 59, 59)), 'halloween'); assert.equal(id(d(2027, 11, 1, 0)), undefined);
  for (let i = 0; i < 366 * 12; i++) { const x = new Date(2026, 0, 1 + i, 12); assert.ok(Object.values(SEASONS).filter((s) => s.at(x)).length <= 1); }
  const off = partyAt(d(2027, 10, 5)).key; assert.equal(partyAt(d(2027, 12, 5), { seasonOff: off }).on, true); // a escolha é só dessa festa
});
test('Páscoa e Halloween: saudação só no dia, e quantos dias faltam', () => {
  assert.equal(partyGreeting(d(2027, 3, 28), 'Rita').pt, 'Feliz Páscoa, Rita!'); assert.equal(partyGreeting(d(2027, 3, 29)), null); assert.equal(partyGreeting(d(2027, 10, 31)).en, 'Happy Halloween!'); assert.equal(partyGreeting(d(2027, 10, 30)), null);
  assert.equal(feastAnswer('Quantos dias faltam para a Páscoa?', d(2026, 12, 26)).pt, 'Faltam 92 dias para a próxima Páscoa.'); assert.equal(feastAnswer('How many days until Halloween?', d(2027, 10, 1)).en, '30 days until Halloween.');
  assert.match(feastAnswer('quanto falta para o Halloween', d(2027, 10, 31)).pt, /hoje/); assert.match(feastAnswer('quantos dias faltam para a pascoa', d(2027, 3, 27)).pt, /amanhã/);
});
test('o aspeto normal dura só até ao fim dessa festa', () => {
  const key = partyAt(d(2026, 12, 26)).key;
  assert.equal(partyAt(d(2026, 12, 31, 23), { seasonOff: key }).on, false);
  assert.equal(partyAt(d(2027, 12, 1), { seasonOff: key }).on, true);
});
test('as cores da pessoa ficam intactas e o texto lê-se, com e sem imagem', () => {
  const mine = Object.freeze({ main: '#123456', wave: '#abcdef', background: '#ffffff', image: true, dim: 70, size: 'large' }), before = JSON.stringify(mine);
  const look = withParty(mine, partyAt(d(2026, 12, 25)));
  assert.equal(JSON.stringify(mine), before); assert.equal(look.image, true); assert.equal(look.size, 'large'); assert.notEqual(look.background, mine.background);
  assert.deepEqual(withParty(mine, partyAt(d(2027, 1, 1))), mine);
  for (const s of Object.values(SEASONS)) for (const image of [false, true]) {
    const p = palette({ ...mine, image, ...s.colors });
    for (const [a, b] of [['--text', '--night'], ['--text', '--panel'], ['--muted', '--night'], ['--muted', '--panel'], ['--suit-text', '--night'], ['--sky-text', '--night'], ['--suit-ink', '--suit'], ['--bad', '--night']]) assert.ok(contrast(p[a], p[b]) >= 4.5, `${a}/${b}`);
  }
});
test('saudações nos dias certos, com ou sem nome', () => {
  assert.equal(partyGreeting(d(2026, 12, 24), 'Rita').pt, 'Feliz Natal, Rita!'); assert.equal(partyGreeting(d(2026, 12, 25)).en, 'Merry Christmas!');
  assert.equal(partyGreeting(d(2026, 12, 31), 'Rita').pt, 'Boas entradas, Rita!');
  for (const x of [d(2026, 12, 23), d(2026, 12, 26), d(2027, 1, 1), d(2026, 11, 24)]) assert.equal(partyGreeting(x, 'Rita'), null);
});
test('dias para o Natal, também no dia e depois', () => {
  assert.equal(daysToChristmas(d(2026, 12, 24, 23, 59)), 1); assert.equal(daysToChristmas(d(2026, 12, 25, 23)), 0); assert.equal(daysToChristmas(d(2026, 12, 26)), 364);
  assert.equal(daysToChristmas(d(2027, 12, 26)), 365); assert.equal(daysToChristmas(d(2026, 3, 1)), 299); // 2028 é bissexto; a hora de verão não conta
  for (const q of ['Quantos dias faltam para o Natal?', 'quantos dias é que faltam para o natal', 'Quanto falta para o Natal?', 'Quantos dias até ao Natal?', 'Olá, quanto tempo falta para o Natal?', 'How many days until Christmas?', 'how long is it till Christmas']) assert.ok(feastAnswer(q, d(2026, 12, 1)), q);
  assert.equal(feastAnswer('Quantos dias faltam para o Natal?', d(2026, 12, 1)).pt, 'Faltam 24 dias para o Natal.');
  assert.match(feastAnswer('Quantos dias faltam para o Natal?', d(2026, 12, 25)).pt, /hoje/);
  assert.equal(feastAnswer('Quantos dias faltam para o Natal?', d(2026, 12, 26)).pt, 'Faltam 364 dias para o próximo Natal.');
  for (const q of ['O que é o Natal?', 'Quantos dias faltam para o Natal de 2030?', 'Dá-me ideias para o Natal']) assert.equal(feastAnswer(q, d(2026, 12, 1)), null, q);
});
test('a resposta certa não gasta a IA', async () => {
  let asked = 0; const out = [];
  const c = new Conversation({ settings: () => ({ language: 'auto', wake: null, name: 'Rita', chat: {} }), provider: () => ({ chat: async function* () { asked++; yield { text: 'IA' }; } }), tools: { definitions: [] }, transcribe: async () => '', synthesize: async () => null, detectWake: async () => false, emit: (k, v) => out.push([k, v]), quick: (x) => feastAnswer(x, d(2026, 12, 20)) });
  await c.onText('Quantos dias faltam para o Natal?');
  assert.equal(asked, 0); assert.ok(out.some(([k, v]) => k === 'reply-end' && v === 'Faltam 5 dias para o Natal.'));
  await c.onText('Conta-me uma história'); assert.equal(asked, 1); c.sleep(); clearTimeout(c.sleepTimer);
});
test('nome: escrito fica como a pessoa quer, e a voz pode dizê-lo de outra forma', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-')); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const safe = { isEncryptionAvailable: () => true, encryptString: (s) => Buffer.from(s), decryptString: (b) => b.toString() };
  const m = new Memory(dir, safe), tools = createTools({ helper: {}, onAction() {}, memory: m });
  assert.equal(cleanName('ritafixe'), 'Ritafixe'); assert.equal(m.setName('ritafixe', true), 'ritafixe');
  m.setSay('Rita Fixe'); assert.equal(new Memory(dir, safe).say, 'Rita Fixe');
  assert.equal(sayName('Olá, ritafixe! E ritafixes?', m.name, m.say), 'Olá, Rita Fixe! E ritafixes?'); assert.equal(sayName('Olá', '', ''), 'Olá');
  tools.beginTurn('trata-me por supermaria'); await tools.runTool('set_user_name', { name: 'supermaria' });
  assert.equal(m.name, 'supermaria'); assert.equal(m.say, ''); // a pronúncia era do nome antigo
  tools.beginTurn('chamo-me rui'); await tools.runTool('set_user_name', { name: 'rui' }); assert.equal(m.name, 'Rui');
  assert.equal(new Memory(dir, safe).facts.length, 0);
});
