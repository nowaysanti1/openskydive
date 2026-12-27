'use strict';
let language = 'pt', state = 'waiting', mic = true, control = false, quiet = null, held = false;
const $ = (id) => document.getElementById(id);
function render() {
  const s = STRINGS[language === 'en' ? 'en' : 'pt'];
  const busy = ['transcribing', 'thinking', 'speaking'].includes(state);
  const shown = held ? 'hearing' : control ? (control === 'real' ? 'controlreal' : 'control') : !busy && quiet && (mic || quiet.why === 'pause') ? `quiet_${quiet.why}` : !busy && !mic ? 'muted' : state;
  document.documentElement.lang = language === 'en' ? 'en' : 'pt';
  document.body.dataset.state = shown;
  $('label').textContent = s[`s_${shown}`] || '';
  $('stop').hidden = !busy && !control;
  $('stop').setAttribute('aria-label', s.stop); $('stop').title = s.stop;
  $('resume').hidden = !shown.startsWith('quiet_');
  const again = s[shown === 'quiet_pause' ? 'resume' : 'listenAnyway'];
  $('resume').setAttribute('aria-label', again); $('resume').title = again;
  $('talk').setAttribute('aria-label', s[mic ? 'micOff' : 'micOn']); $('talk').title = s[mic ? 'micOff' : 'micOn'];
  $('open').setAttribute('aria-label', s.openWindow); $('open').title = s.openWindow;
}
overlay.onData((d) => {
  if (d.language) language = d.language;
  if (d.state) state = d.state;
  if ('mic' in d) mic = d.mic;
  if ('hold' in d) held = d.hold;
  if ('quiet' in d) quiet = d.quiet;
  if ('control' in d) control = d.control;
  if (d.colors) for (const [k, v] of Object.entries(palette(d.colors))) document.documentElement.style.setProperty(k, v);
  if ('party' in d) { // enfeites só durante a festa
    const on = d.party?.on;
    $('logo').setAttribute('src', `../assets/${on ? SEASONS[d.party.id].logo : 'logo.svg'}`);
    $('lights').hidden = !on; $('lights').className = on ? SEASONS[d.party.id].light : '';
    if (on) [...$('lights').children].forEach((b, i) => { b.style.background = SEASONS[d.party.id].lights[i % 4]; });
  }
  render();
});
$('stop').addEventListener('click', () => overlay.stop());
$('resume').addEventListener('click', () => overlay.resume());
$('open').addEventListener('click', () => overlay.open());
pressable($('talk'), Object.fromEntries(['begin', 'firm', 'end', 'cancel', 'click'].map((p) => [p, () => overlay.press(p)])));
render();
