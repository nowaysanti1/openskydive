'use strict';
/* Camada das festas: cores, logótipo, neve e botão festa/normal. As cores e a imagem da pessoa ficam por baixo, intactas. */
let snowing = false, snowAt = 0, focused = document.hasFocus();
const flakes = [];
const partyOn = () => (config?.party?.on ? config.party : null);
function renderParty() {
  const party = config.party, on = !!partyOn();
  const src = `../assets/${on ? SEASONS[party.id].logo : 'logo.svg'}`;
  for (const img of document.querySelectorAll('img.logo')) if (img.getAttribute('src') !== src) img.setAttribute('src', src);
  $('party').hidden = !party;
  $('party').setAttribute('aria-pressed', String(on));
  $('party').querySelector('use').setAttribute('href', `#${party ? SEASONS[party.id].icon : 'i-party'}`);
  $('snow').dataset.fall = on ? SEASONS[party.id].fall : ''; const en = config.language === 'en', name = party ? SEASONS[party.id].title[en ? 1 : 0] : '';
  $('party').dataset.tip = on ? 'tip_partyOff' : 'tip_partyOn';
  $('opt-season').value = config.season;
  $('opt-season-snow').checked = config.seasonSnow; $('opt-season-sounds').checked = config.seasonSounds;
  $('opt-season-snow').disabled = $('opt-season-sounds').disabled = config.season === 'never';
  $('season-hint').textContent = on ? t('seasonNow', name) : t('seasonHint');
  $('snow-hint').textContent = config.season !== 'never' && calm.matches ? t('snowCalm') : ''; $('snow-hint').hidden = !$('snow-hint').textContent;
  fallSnow();
}
$('party').addEventListener('click', async () => { hideTip(); config = await sky.party(!partyOn()); renderLook(); labelTips(); });
$('opt-season').addEventListener('change', (e) => change({ season: e.target.value }));
$('opt-season-snow').addEventListener('change', (e) => change({ seasonSnow: e.target.checked }));
$('opt-season-sounds').addEventListener('change', (e) => change({ seasonSounds: e.target.checked }));

// Neve, pétalas ou morcegos: só com a janela à frente. Escondida, minimizada, atrás de outra ou com animações reduzidas, não gasta nada.
const snowWanted = () => !game?.on && !!partyOn() && config.seasonSnow && !calm.matches;
function fallSnow() {
  const c = $('snow');
  c.hidden = !snowWanted();
  if (c.hidden) { flakes.length = 0; return; }
  if (!snowing && seen && focused) { snowing = true; requestAnimationFrame(snow); }
}
function snow(now) {
  if (!snowWanted() || !seen || !focused) { snowing = false; return; }
  setTimeout(() => requestAnimationFrame(snow), 50); // cerca de 16 imagens por segundo chegam para neve lenta
  const c = $('snow'), W = innerWidth, H = innerHeight, step = Math.min(120, now - snowAt) / 1000;
  snowAt = now;
  if (c.width !== W || c.height !== H) { c.width = W; c.height = H; }
  const { fall, lights } = SEASONS[partyOn().id], many = Math.min(60, Math.round((W * H) / 16000));
  const want = fall === 'bats' ? Math.ceil(many / 6) : fall === 'petals' ? Math.ceil(many / 2) : many;
  while (flakes.length < want) flakes.push({ c: flakes.length, x: Math.random() * W, y: Math.random() * H, r: 1 + Math.random() * 1.8, v: 14 + Math.random() * 22, s: Math.random() * 6 });
  flakes.length = want;
  const g = c.getContext('2d');
  g.clearRect(0, 0, W, H);
  if (fall !== 'snow') { for (const f of flakes) (fall === 'bats' ? bat : petal)(g, f, now, step, W, H, lights); return; }
  g.fillStyle = '#fff';
  g.beginPath();
  for (const f of flakes) {
    f.y += f.v * step; f.x += Math.sin(now / 1700 + f.s) * 7 * step;
    if (f.y > H + 4) { f.y = -4; f.x = Math.random() * W; }
    g.moveTo(f.x + f.r, f.y); g.arc(f.x, f.y, f.r, 0, 7);
  }
  g.fill();
}
// Pétalas que caem a rodar, nas cores da festa.
function petal(g, f, now, step, W, H, colors) {
  f.y += f.v * 0.9 * step; f.x += Math.sin(now / 1500 + f.s) * 16 * step;
  if (f.y > H + 10) { f.y = -10; f.x = Math.random() * W; }
  const r = 5 + f.r * 2.6;
  g.save(); g.translate(f.x, f.y); g.rotate(now / 2600 + f.s); g.scale(1, 0.45 + 0.35 * Math.abs(Math.sin(now / 1100 + f.s)));
  g.fillStyle = colors[f.c % 3];
  g.beginPath(); g.moveTo(0, r); g.bezierCurveTo(r * 1.1, r * 0.3, r * 0.9, -r, r * 0.25, -r); g.lineTo(0, -r * 0.7); g.lineTo(-r * 0.25, -r); g.bezierCurveTo(-r * 0.9, -r, -r * 1.1, r * 0.3, 0, r); g.fill();
  g.restore();
}
// Morcegos que atravessam devagar, a bater as asas.
function bat(g, f, now, step, W, H, colors) {
  const way = f.c % 2 ? 1 : -1, r = 7 + f.r * 4;
  f.x += way * (f.v + 10) * step; f.y += Math.sin(now / 900 + f.s) * 12 * step;
  if (f.x > W + 40 || f.x < -40) { f.x = way > 0 ? -39 : W + 39; f.y = Math.random() * H; }
  const up = Math.sin(now / 150 + f.s * 3) * 0.55;
  g.save(); g.translate(f.x, f.y); g.scale(r / 10, r / 10); g.fillStyle = colors[1];
  for (const side of [1, -1]) {
    g.beginPath(); g.moveTo(0, -3); g.quadraticCurveTo(side * 8, -9 - up * 9, side * 20, -4 - up * 12);
    g.quadraticCurveTo(side * 16, 1 - up * 6, side * 15, 5 - up * 6); g.quadraticCurveTo(side * 11, 0, side * 8, 5 - up * 2); g.quadraticCurveTo(side * 5, 2, 0, 6); g.fill();
    g.beginPath(); g.moveTo(0, -4); g.lineTo(side * 3.2, -9); g.lineTo(side * 3.4, -3); g.fill(); // orelhas
  }
  g.beginPath(); g.ellipse(0, 0, 3.6, 5.5, 0, 0, 7); g.fill();
  g.restore();
}
addEventListener('focus', () => { focused = true; if (config) fallSnow(); });
addEventListener('blur', () => { focused = false; });
calm.addEventListener('change', () => renderParty());

// Enfeites à volta do botão, um de cada, sempre direitos.
function egg(g, color) {
  const shape = () => { g.beginPath(); g.moveTo(0, -10); g.bezierCurveTo(6.5, -10, 8, 0, 8, 2.500); g.bezierCurveTo(8, 7.500, 4.500, 10, 0, 10); g.bezierCurveTo(-4.500, 10, -8, 7.500, -8, 2.500); g.bezierCurveTo(-8, 0, -6.500, -10, 0, -10); };
  g.save(); shape(); g.fillStyle = color; g.fill(); g.clip();
  g.strokeStyle = '#fff'; g.lineWidth = 2; g.beginPath(); g.moveTo(-9, 1); for (let x = -9, i = 0; x <= 9; x += 3, i++) g.lineTo(x, i % 2 ? 4 : 0); g.stroke();
  g.fillStyle = '#fff'; for (const x of [-3.500, 0, 3.500]) { g.beginPath(); g.arc(x, x ? -4 : -5.500, 1, 0, 7); g.fill(); }
  g.restore();
}
function flower(g, color, lit) {
  g.fillStyle = color; for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 - Math.PI / 2 + (lit ? 0.15 : -0.15); g.beginPath(); g.arc(Math.cos(a) * 3.8, Math.sin(a) * 3.8, 3, 0, 7); g.fill(); }
  g.fillStyle = '#ffd75e'; g.beginPath(); g.arc(0, 0, 2.400, 0, 7); g.fill();
}
function pumpkin(g, color, lit) {
  g.fillStyle = '#6fa83a'; g.fillRect(-1.200, -10, 2.800, 4.500);
  g.fillStyle = '#e06a0c'; for (const x of [-5, 5]) { g.beginPath(); g.ellipse(x, 0.5, 5, 6.800, 0, 0, 7); g.fill(); }
  g.fillStyle = '#ff8a1f'; g.beginPath(); g.ellipse(0, 0.5, 6, 7.400, 0, 0, 7); g.fill();
  g.fillStyle = lit ? '#ffe27a' : '#3a1450'; // acende e apaga por dentro
  for (const s of [1, -1]) { g.beginPath(); g.moveTo(s * 1.500, 0); g.lineTo(s * 4, -4); g.lineTo(s * 6, 0); g.fill(); }
  g.beginPath(); g.moveTo(-6, 2); g.quadraticCurveTo(0, 4.500, 6, 2); g.quadraticCurveTo(0, 9, -6, 2); g.fill();
}
function glow(g, color, lit) { g.globalAlpha = lit ? 1 : 0.4; g.fillStyle = '#b48bff'; g.beginPath(); g.arc(0, 0, lit ? 3.600 : 3, 0, 7); g.fill(); }

// Luzes à volta do botão redondo, desenhadas com o mostrador.
function drawLights(g, unit, now) {
  const party = partyOn();
  if (!party) return;
  const { lights, light } = SEASONS[party.id], n = light === 'bulbs' ? 16 : 12, r = 84 * unit;
  g.beginPath(); g.arc(0, 0, r, 0, 7); g.lineWidth = 1.5 * unit; g.strokeStyle = waveColors[2]; g.stroke();
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2, lit = calm.matches || (i + Math.floor(now / 900)) % 2 === 0;
    g.globalAlpha = lit ? 1 : 0.4; g.fillStyle = lights[i % lights.length];
    if (light !== 'bulbs') { g.globalAlpha = 1; g.save(); g.translate(Math.cos(a) * r, Math.sin(a) * r); g.scale(unit, unit); (light === 'eggs' ? (i % 2 ? flower : egg) : (i % 2 ? glow : pumpkin))(g, lights[(i >> 1) % 4], lit); g.restore(); continue; }
    g.beginPath(); g.arc(Math.cos(a) * r, Math.sin(a) * r, (lit ? 4.6 : 3.8) * unit, 0, 7); g.fill();
  }
  g.globalAlpha = 1;
}
// Guizos feitos aqui, sem ficheiros de som: três toques, cada festa com os seus, com parciais como os de um sino pequeno.
function jingle(ctx) {
  SEASONS[partyOn().id].notes.forEach(([freq, at]) => [[1, 0.06, 0.55], [2.76, 0.025, 0.28], [5.4, 0.012, 0.14]].forEach(([k, loud, long]) => {
    const o = ctx.createOscillator(), g = ctx.createGain(), when = ctx.currentTime + at;
    o.frequency.value = freq * k;
    g.gain.setValueAtTime(0, when); g.gain.linearRampToValueAtTime(loud, when + 0.004); g.gain.exponentialRampToValueAtTime(0.0005, when + long);
    o.connect(g).connect(outVolume); o.start(when); o.stop(when + long + 0.02);
  }));
}
