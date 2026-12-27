'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const { palette, contrast, THEMES } = require('../ui/colors.js');
const { mergeAppearance } = require('../src/appearance');
test('o texto lê-se com qualquer combinação de cores', () => {
  for (const bg of ['#000000', '#ffffff', '#808080', '#767676', '#ff0000', '#ffff00', ...Object.values(THEMES).map((t) => t.background)]) {
    for (const c of ['#ff0000', '#ffffff', '#000000', '#808080', bg]) {
      const p = palette({ main: c, wave: c, background: bg });
      for (const [a, b] of [['--text', '--night'], ['--text', '--panel'], ['--muted', '--night'], ['--muted', '--panel'], ['--suit-text', '--night'], ['--sky-text', '--night'], ['--suit-ink', '--suit'], ['--bad', '--night']]) {
        assert.ok(contrast(p[a], p[b]) >= 4.0, `${bg} ${c} ${a}/${b} ${contrast(p[a], p[b]).toFixed(2)}`);
      }
    }
  }
});
test('aparência só aceita valores válidos', () => {
  const a = mergeAppearance({}, { main: 'url(x)', wave: '#ABCDEF', dim: 5, size: 'enorme' });
  assert.equal(a.main, '#ff9147'); assert.equal(a.wave, '#abcdef'); assert.equal(a.dim, 70); assert.equal(a.size, 'normal');
});
test('textos completos nas duas línguas', () => {
  const ui = (f) => fs.readFileSync(`${__dirname}/../ui/${f}`, 'utf8');
  const S = new Function(`${ui('i18n.js')};${ui('i18n-more.js')};return STRINGS`)();
  assert.deepEqual(Object.keys(S.pt).sort(), Object.keys(S.en).sort());
  const html = ui('index.html'), code = ['app.js', 'side.js', 'prefs.js', 'plugins.js', 'party.js', 'known.js', 'gaming.js', 'files.js', 'translator.js', 'guide.js', 'updates.js', 'account.js', 'god.js', 'talkbutton.js', 'slashbox.js'].map(ui).join('\n');
  for (const m of html.matchAll(/data-(?:t|p|ph|l|tip)="(\w+)"/g)) assert.ok(S.pt[m[1]], m[1]);
  for (const m of html.matchAll(/<button (?![^>]*(?:data-tip|side-veil))[^>]*>/g)) assert.fail(`botão sem dica: ${m[0]}`);
  for (const m of code.matchAll(/\bt\('(\w+)'/g)) assert.ok(S.pt[m[1]], m[1]);
  for (const m of code.matchAll(/'(tip_\w+)'/g)) assert.ok(S.pt[m[1]], m[1]);
  for (const m of code.matchAll(/\$\('([\w-]+)'\)/g)) assert.ok(html.includes(`id="${m[1]}"`), m[1]);
});
