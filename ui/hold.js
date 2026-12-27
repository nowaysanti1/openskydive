'use strict';
// Um botão com dois gestos: clique, ou segurar. O som começa a ser guardado logo no toque, para não se perder o início da frase.
const HOLD_MS = 280;
function pressable(el, on) {
  let active = false, firm = false, timer = 0;
  const start = () => {
    if (active) return;
    active = true; firm = false; on.begin();
    timer = setTimeout(() => { firm = true; on.firm(); }, HOLD_MS);
  };
  // lost: perdeu o foco ou o toque a meio. O que já foi dito conta na mesma; um toque curto não é um clique.
  const stop = (lost) => {
    if (!active) return;
    active = false; clearTimeout(timer);
    if (firm) on.end(); else { on.cancel(lost); if (!lost) on.click(); }
  };
  el.addEventListener('pointerdown', (e) => { if (e.button !== 0) return; try { el.setPointerCapture(e.pointerId); } catch {} start(); });
  el.addEventListener('pointerup', () => stop(false)); // com o rato preso ao botão, vale também se largar fora dele
  el.addEventListener('pointercancel', () => stop(true));
  el.addEventListener('lostpointercapture', () => stop(true));
  el.addEventListener('contextmenu', (e) => e.preventDefault());
  el.addEventListener('keydown', (e) => { if (e.key !== ' ' && e.key !== 'Enter') return; e.preventDefault(); if (!e.repeat) start(); });
  el.addEventListener('keyup', (e) => { if (e.key !== ' ' && e.key !== 'Enter') return; e.preventDefault(); stop(false); });
  el.addEventListener('blur', () => stop(true));
  addEventListener('blur', () => stop(true));
  el.addEventListener('click', (e) => { if (e.detail === 0 && !active) on.click(); }); // leitores de ecrã
}
