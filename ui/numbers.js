'use strict';
overlay.onData(({ items }) => {
  document.body.replaceChildren(...items.map(({ n, x, y }) => {
    const b = document.createElement('b');
    b.textContent = n; b.style.left = `${x}px`; b.style.top = `${y}px`;
    return b;
  }));
});
