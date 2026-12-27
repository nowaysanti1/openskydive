'use strict';
/* Modo Gaming: a página, e o microfone que só abre pelo atalho */
let heavy = null;
const gigas = (b) => (b >= 1024 ** 3 ? `${(b / 1024 ** 3).toFixed(1)} GB` : `${Math.round(b / 1048576)} MB`).replace('.', config.language === 'en' ? '.' : ',');
function renderGaming() {
  if (!game) return;
  $('open-gaming').classList.toggle('lit', game.on);
  if ($('gaming').hidden) return;
  $('game-toggle').textContent = t(game.on ? 'gameOff' : 'gameOn'); $('game-toggle').setAttribute('aria-pressed', String(game.on));
  $('game-state').textContent = !game.on ? '' : `${game.why === 'auto' ? t('gameIsAuto', game.game) : t('gameIsOn')} ${!game.shut ? '' : game.shortcut ? t('d_game', shortcutText()) : t('d_gameButton')}`; $('game-state').className = 'result ok';
  const num = (v) => String(v).replace('.', config.language === 'en' ? '.' : ',');
  $('game-gain').textContent = !game.on ? '' : `${game.before && game.after ? t('gameGain', gigas(game.before.memory), gigas(game.after.memory), num(game.before.cpu), num(game.after.cpu)) : t('gameMeasuring')}${game.kept?.includes('chrome') ? ` ${t('gameKept')}` : ''}`;
  $('opt-game-auto').checked = game.auto; $('opt-game-listen').value = game.listen;
  $('game-listen-hint').textContent = t(game.listen === 'shortcut' ? 'gameShortcutHint' : 'gameNormalHint');
  $('game-close').hidden = !heavy?.length;
}
function renderHeavy(was = []) {
  $('game-list').replaceChildren(...(heavy || []).map((a) => {
    const box = make('input', { type: 'checkbox', value: a.name, checked: was.includes(a.name) }), li = make('li', {}, make('label', { className: 'option check' }, make('span', { textContent: `${a.label}, ${gigas(a.memory)}` }), box));
    box.addEventListener('change', () => { $('game-close').disabled = !picks().length; }); return li;
  }));
  $('game-close').hidden = !heavy?.length; $('game-close').disabled = !picks().length;
}
const picks = () => [...document.querySelectorAll('#game-list input:checked')].map((x) => x.value);
const gameSay = (text, kind = '') => { $('game-result').textContent = text; $('game-result').className = `result ${kind}`; };
async function lookHeavy() {
  const was = picks(); $('game-look').disabled = true; gameSay(t('gameLooking'));
  heavy = await sky.game('heavy').catch(() => null); $('game-look').disabled = false;
  gameSay(heavy ? (heavy.length ? '' : t('gameNone')) : t('gameLookFail'), heavy ? '' : 'bad'); renderHeavy(was);
}
$('game-look').addEventListener('click', lookHeavy);
$('game-close').addEventListener('click', async () => {
  const r = await sky.game('close', picks()).catch(() => null); if (r?.canceled) return;
  await lookHeavy();
  if (r) gameSay([r.closed.length ? t('gameClosed', r.closed.join(', ')) : '', r.open.length ? t('gameStill', r.open.join(', ')) : ''].filter(Boolean).join(' '), r.open.length ? 'bad' : 'ok');
});
$('game-toggle').addEventListener('click', () => sky.game('set', !game.on));
$('opt-game-auto').addEventListener('change', async (e) => { config = await sky.settings({ gameAuto: e.target.checked }); });
$('opt-game-listen').addEventListener('change', async (e) => { config = await sky.settings({ gameListen: e.target.value }); });
function openGaming() { leaveTalk(); stopMicTest(); showPage('gaming'); heavy = null; renderHeavy(); gameSay(''); tuck(); renderChats(); renderGaming(); $('gaming').scrollTop = 0; }
$('open-gaming').addEventListener('click', openGaming);
$('gaming-back').addEventListener('click', () => openTalk());

/* Só pelo atalho: abre o microfone para um pedido e fecha-o quando a conversa acaba. */
async function gameKey() {
  if (quiet) return talkNow();
  if ($('talk').hidden) await openTalk();
  if (gameTalk) return endGameTalk();
  gameTalk = true; audioContext().resume(); micQueue = micQueue.then(syncMic); await micQueue;
  if (!gameTalk) return;
  sky.mic(true); sky.wake(); render();
}
function endGameTalk() { gameTalk = false; sky.stop(); sky.mic(micOn); micQueue = micQueue.then(syncMic); render(); }
sky.onEvent(({ type, data }) => {
  if (type !== 'game') return;
  const was = game; game = data;
  if (was?.shut && !game.shut) gameTalk = false;
  document.body.classList.toggle('in-game', game.on);
  if (!config) return;
  micQueue = micQueue.then(syncMic); fallSnow(); render(); renderGaming();
  if (was?.on && !game.on && !$('talk').hidden && !micOn) render();
});
