'use strict';
/* Botão redondo: clicar silencia ou volta a ligar; segurar fala, sem a frase de ativação. O indicador flutuante usa o mesmo. */
let lastTimer = 0;
const talkButton = {
  begin() {
    if ($('talk').hidden || holding) return;
    audioContext().resume(); stopRing();
    holding = true; sky.hold('begin');
    micQueue = micQueue.then(syncMic);
  },
  firm() {
    if (!holding) return;
    held = true; sky.hold('firm'); render();
    lastTimer = setTimeout(() => talkButton.end(), 27_000); // o reconhecimento lê 28 s de cada vez
  },
  end() {
    if (!holding || !held) return;
    clearTimeout(lastTimer); held = false; render();
    // As últimas sílabas ainda vêm a caminho.
    setTimeout(() => { holding = false; sky.hold('end'); micQueue = micQueue.then(syncMic); render(); }, 160);
  },
  cancel(lost) {
    if (!holding) return;
    holding = false; sky.hold('cancel');
    if (lost) micQueue = micQueue.then(syncMic); // num clique, o microfone segue logo para o estado novo
  },
  click() {
    if ($('talk').hidden) return;
    audioContext().resume();
    if (game?.shut && !quiet) return void gameKey();
    if (quiet?.why === 'pause') talkNow();
    else if (!micOn && state === 'speaking') { sky.stop(); micQueue = micQueue.then(syncMic); } // já está silenciado: um clique cala-o
    else setMic(!micOn);
  },
};
pressable($('mic'), talkButton);

/* Alarme: toca até ser parado, um minuto no máximo */
let ring = null;
function startRing() {
  stopRing();
  let left = 20; chime(3);
  ring = setInterval(() => { if (--left <= 0) stopRing(); else chime(3); }, 3000);
  $('ring-stop').hidden = false;
}
function stopRing() { clearInterval(ring); ring = null; $('ring-stop').hidden = true; }
$('ring-stop').addEventListener('click', () => { stopRing(); sky.stop(); });
sky.onEvent(({ type, data }) => {
  if (type === 'press') talkButton[data]?.();
  else if (type === 'alarm') { if (data?.ring) startRing(); else chime(3); }
  else if (type === 'user' || type === 'wake' || (type === 'quiet' && data)) stopRing();
  else if (type === 'action' && /^power_/.test(data.name)) showPower(data.name !== 'power_cancel');
  else if (type === 'ui') runUi(data);
});

/* Os dez segundos antes de desligar: um botão bem à vista para desistir */
let powerTimer = 0;
function showPower(on) { clearTimeout(powerTimer); $('power-stop').hidden = !on; if (on) powerTimer = setTimeout(() => showPower(false), 10_000); }
$('power-stop').addEventListener('click', () => { showPower(false); sky.text('/pc cancelar'); });

/* O que os comandos "/" fazem na janela */
function runUi(what) {
  ({ new: () => $('new-chat').click(), plugins: openPlugins, settings: openSetup, help: openHelp, pause15: () => sky.pause(15), pause60: () => sky.pause(60), resume: talkNow })[what]?.();
}
