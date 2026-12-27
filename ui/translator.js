'use strict';
/* Modo tradutor: cada frase aparece com a tradução em grande, para a outra pessoa também a ler */
const LANG_NAME = { pt: 'PT', en: 'EN' };
function addTranslation(d) {
  let box = document.querySelector(`.said[data-id="${d.id}"]`);
  if (!box) { box = make('div', { className: 'said' }, make('p', { className: 'first' }), make('p', { className: 'second', textContent: '…' })); box.dataset.id = d.id; $('log').append(box); }
  box.querySelector('.first').textContent = `${d.from ? `${LANG_NAME[d.from]} · ` : ''}${d.text}`;
  const second = box.querySelector('.second');
  if (d.failed) second.textContent = t('trFailed');
  else if (d.out) {
    second.textContent = d.out; second.lang = d.to === 'en' ? 'en' : 'pt-PT';
    const again = make('button', { type: 'button', className: 'link', textContent: t('trAgain') }); again.setAttribute('aria-label', `${t('trAgain')}: ${d.out}`);
    again.addEventListener('click', () => { audioContext().resume(); sky.translator('say', { text: d.out, lang: d.to }); }); box.append(again);
  }
  scrollLog();
}
$('translate').addEventListener('click', async () => {
  audioContext().resume(); const on = !translator.on, r = await sky.translator('set', on);
  if (r) return void addLine('note', r);
  if (on && !micOn) setMic(true);
});
sky.onEvent(({ type, data }) => {
  if (type === 'translation') addTranslation(data);
  else if (type === 'translator') {
    const was = translator.on; translator = data; if (!config) return;
    if (was !== data.on) addLine('note', data.on ? t(data.cloud ? 'trNoteCloud' : 'trNoteLocal', data.cloud) : t('trEnded'));
    render();
  }
});
