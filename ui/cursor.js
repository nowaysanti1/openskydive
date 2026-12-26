'use strict';
// Só desenho: recebe a cor principal, quando carregar e quando a IA está a pensar.
let pressTimer;
overlay.onData((d) => {
  const root = document.documentElement, set = (k, v) => root.style.setProperty(k, v);
  if (d.main) {
    set('--main', d.main); set('--light', mix(d.main, '#ffffff', 0.32)); set('--deep', mix(d.main, '#000000', 0.08));
    set('--edge', luminance(d.main) > 0.75 ? '#26303f' : '#ffffff'); // uma seta quase branca precisa de contorno escuro
  }
  if ('thinking' in d) root.classList.toggle('thinking', d.thinking);
  if (d.press) { root.classList.add('press'); clearTimeout(pressTimer); pressTimer = setTimeout(() => root.classList.remove('press'), 150); }
});
