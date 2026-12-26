'use strict';
let language = 'pt', state = 'waiting', mic = true, control = false;
const $ = (id) => document.getElementById(id);
function render() {
  const s = STRINGS[language === 'en' ? 'en' : 'pt'];
  const busy = ['transcribing', 'thinking', 'speaking'].includes(state);
  const shown = control ? (control === 'real' ? 'controlreal' : 'control') : !busy && !mic ? 'muted' : state;
  document.documentElement.lang = language === 'en' ? 'en' : 'pt';
  document.body.dataset.state = shown;
  $('label').textContent = s[`s_${shown}`] || '';
  $('stop').hidden = !busy && !control;
  $('stop').setAttribute('aria-label', s.stop); $('stop').title = s.stop;
  $('open').setAttribute('aria-label', s.openWindow); $('open').title = s.openWindow;
}
overlay.onData((d) => {
  if (d.language) language = d.language;
  if (d.state) state = d.state;
  if ('mic' in d) mic = d.mic;
  if ('control' in d) control = d.control;
  if (d.colors) for (const [k, v] of Object.entries(palette(d.colors))) document.documentElement.style.setProperty(k, v);
  render();
});
$('stop').addEventListener('click', () => overlay.stop());
$('open').addEventListener('click', () => overlay.open());
render();
