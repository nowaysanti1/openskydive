'use strict';
// Calcula todas as cores a partir de três escolhas e garante que o texto se lê sempre.
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hex = (c) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}`;
const mix = (a, b, t) => hex(rgb(a).map((v, i) => v + (rgb(b)[i] - v) * t));
function luminance(c) {
  const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}
function contrast(a, b) {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const inkOn = (bg) => (contrast('#ffffff', bg) >= contrast('#0d1117', bg) ? '#ffffff' : '#0d1117');
// Aproxima a cor do texto até se distinguir bem de todos os fundos onde aparece.
function readable(color, grounds, min = 4.5) {
  const target = inkOn(grounds[0]);
  for (let t = 0; t <= 1; t += 0.05) { const c = mix(color, target, t); if (grounds.every((g) => contrast(c, g) >= min)) return c; }
  return target;
}
function palette({ main, wave, background, image, dim }) {
  const ink = inkOn(background);
  // Em fundos de tom médio o painel afasta-se da cor do texto, para não lhe tirar contraste.
  const panel = mix(background, contrast(ink, background) > 8 ? ink : ink === '#ffffff' ? '#000000' : '#ffffff', 0.07);
  // Com imagem, conta também com o pior caso: um pedaço da cor do próprio texto por baixo do véu.
  const both = image ? [background, panel, mix(background, ink, 1 - dim / 100)] : [background, panel];
  const text = mix(ink, background, 0.06);
  return {
    '--night': background, '--panel': panel, '--line': mix(background, ink, 0.22), '--text': readable(text, both, 7),
    '--muted': readable(mix(ink, background, 0.35), both), '--suit': main, '--suit-ink': inkOn(main), '--suit-text': readable(main, both),
    '--sky': wave, '--sky-ink': inkOn(wave), '--sky-text': readable(wave, both), '--mark': readable(main, [background], 3),
    '--wave': readable(wave, [background], 3), '--good': readable('#7fd9a4', both), '--bad': readable('#ff9a94', both),
  };
}
const THEMES = {
  night: { main: '#ff9147', wave: '#8fd0ff', background: '#101a2c' },
  sunset: { main: '#ffb23e', wave: '#ff6f91', background: '#2a1230' },
  forest: { main: '#ffd166', wave: '#7ddba3', background: '#10241c' },
  day: { main: '#e4572e', wave: '#1f7ad1', background: '#f4f7fb' },
  black: { main: '#ffffff', wave: '#c9d1d9', background: '#000000' },
};
if (typeof module !== 'undefined') module.exports = { palette, contrast, THEMES };
