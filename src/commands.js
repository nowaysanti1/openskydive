'use strict';
const { norm } = require('./text');
const { pcOrder } = require('./pccontrol');
const { statusOrder } = require('./pcstatus');
const { gamingOrder } = require('./gaming');
const { translatorOrder } = require('./translator');
const { reminderOrder } = require('./plugins/reminders');
// Ordens reconhecidas sem IA, para o modo local: imediatas e fiáveis, ao contrário de um modelo pequeno.
const clean = (s) => s.replace(/^[\s"“”'«»]+|[\s"“”'«».,!?…]+$/g, '').replace(/^(o|a|os|as|the|my|meu|minha)\s+/i, '').replace(/[,\s]+(por favor|se faz favor|please|now|agora)$/i, '').trim();
const LEAD = /^(?:(?:ok|olha|então|e|and|then|depois|hey|please|por favor|se faz favor)[, ]+)*(?:(?:podes|consegues|quero que|can you|could you|i want you to)\s+)?(?:please\s+|por favor\s+)?/i;
const V = {
  open: /^(?:abre|abres|abrir|abras|open|launch|start|restaura|mostra-me o|traz)\s+(.+)$/i,
  close: /^(?:fecha|fechas|fechar|feches|close|quit)\s+(.+)$/i,
  minimize: /^(?:minimiza|minimizas|minimizar|minimizes|minimize)\s+(.+)$/i,
  search: /^(?:procura|pesquisa|mostra|mostra-me|põe|poe|toca|search(?: for)?|show(?: me)?|find|play|look up)\s+(.+?)\s+(?:no|na|em|on|in)\s+(google|youtube|spotify|maps|google maps|mapa)$/i,
  wake: /(?:muda|altera|troca|change)\b.*?(?:reconhecimento|palavra|frase|ativação|nome|recognition|wake (?:word|phrase)|name)\b.*?\s(?:para|por|to)\s+(.+)$/i,
  remember: /^(?:lembra-te|recorda|memoriza|remember)\s+(?:de\s+)?(?:que|that)\s+(.+)$/i,
  name: /^(?:(?:olá|ola|oi|hi|hello)[,!. ]+)?(?:(?:lembra(?:-te d)?|guarda|memoriza|remember|save)\s*(?:o|e o)?\s*(?:meu nome|my name)[\s,:]*(?:é|is)?|(?:muda|altera|troca|change)\s+(?:o meu nome|my name)\s+(?:para|to)|(?:eu )?chamo-me|o meu nome é|trata-me por|chama-me|my name is|call me)[\s,:]+(.+)$/i,
  who: /^(?:como (?:é que )?(?:eu )?me chamo(?: eu)?|como é que eu me chamo|qual é o meu nome|sabes o meu nome|(?:what is|what's) my name|do you know my name)$/i,
  unname: /^(?:esquece|apaga|forget|delete)\s+(?:o meu nome|my name)$/i,
  about: /^(?:(?:olá|ola|oi|hi|hello)[,!. ]+)?((?:eu )?(?:gosto (?:muito )?d|adoro|i (?:really )?(?:like|love))\s*.+)$/i,
  time: /^(?:que horas são|diz-me as horas|que dia é hoje|what time is it|what day is it|what's the time)$/i,
};
const NUM = { um: 1, uma: 1, one: 1, dois: 2, duas: 2, two: 2, tres: 3, three: 3, quatro: 4, four: 4, cinco: 5, five: 5, seis: 6, six: 6, sete: 7, seven: 7, oito: 8, eight: 8, nove: 9, nine: 9, dez: 10, ten: 10 };
const ORD = { primeir: 1, first: 1, segund: 2, second: 2, terceir: 3, third: 3, quart: 4, fourth: 4, quint: 5, fifth: 5 };
const KEY_NAMES = [[/^enter$/, 'enter'], [/^tab$/, 'tab'], [/^(esc|escape)$/, 'escape'], [/^(espaco|space)$/, 'space'], [/^(apagar|backspace)$/, 'backspace'], [/^(delete|del)$/, 'delete'], [/^(seta (para )?cima|up( arrow)?)$/, 'up'], [/^(seta (para )?baixo|down( arrow)?)$/, 'down'], [/^(seta (para a )?esquerda|left( arrow)?)$/, 'left'], [/^(seta (para a )?direita|right( arrow)?)$/, 'right']];
const EDIT = [[/^(?:apaga|delete|erase) (?:a )?(?:ultima palavra|(?:the )?last word)$/, 'delete_last_word'], [/^(?:copia|copy)(?: (?:isto|isso|this|that|it))?$/, 'copy'], [/^(?:cola|paste)(?: (?:isto|isso|aqui|this|that|it|here))?$/, 'paste'], [/^(?:corta|cut)(?: (?:isto|isso|this|that|it))?$/, 'cut'],
  [/^(?:seleciona tudo|select all|select everything)$/, 'select_all'], [/^(?:desfaz|anula|undo)(?: (?:isso|isto|that|it))?$/, 'undo'], [/^(?:refaz|redo)(?: (?:isso|that|it))?$/, 'redo'], [/^(?:volta atras|go back)$/, 'back']];
// O que é para escrever fica tal como foi dito, com a pontuação.
function dictated(raw) {
  const m = /^(?:escreve|escrever|type|write)(?:\s+(?:aqui|here))?\s*[:,]?\s+(.+)$/is.exec(raw.trim().replace(LEAD, ''));
  return m && { name: 'type_text', input: { text: m[1].replace(/^["“”'«]+|["“”'»]+$/g, '') } };
}
// Rato e teclado.
// Onde: "na tua janela" é o Chrome do OpenSkydive; "na minha janela" é a que a pessoa tem à frente.
function control(s) {
  const mine = /\s+(?:no teu (?:chrome|navegador)|na tua janela|in your (?:chrome|window|browser))$/i, theirs = /\s+(?:no meu (?:chrome|navegador|ecrã|ecra)|n?esta janela|na minha janela|in (?:my|this) (?:chrome|window|browser))$/i;
  const c = order(s.replace(mine, '').replace(theirs, ''));
  const where = mine.test(s) ? 'openskydive_chrome' : theirs.test(s) ? 'user_window' : null;
  return c && where ? { ...c, input: { ...c.input, where } } : c;
}
function order(s) {
  const n = norm(s);
  let m;
  for (const [re, key] of EDIT) if (re.test(n)) return { name: 'press_key', input: { key } };
  if ((m = /^(?:carrega|carregar|prime|pressiona|press|hit)(?: (?:em|no|na|a tecla|the))* (.+)$/.exec(n))) { const k = KEY_NAMES.find(([re]) => re.test(m[1])); if (k) return { name: 'press_key', input: { key: k[1] } }; }
  if (/^(?:mostra(?:-me)?|poe|show)(?: me)?(?: (?:os|the))? (?:numeros|numbers)$/.test(n)) return { name: 'show_numbers', input: {} };
  if ((m = /^(?:desce|sobe|scroll (?:up|down)|rola para (?:cima|baixo))(?: (?:a|na|the) (?:pagina|page))?( (?:um pouco|um bocado|a little|a bit)| (?:ate ao fim|ate ao inicio|to the end|to the top|to the bottom))?$/.exec(n)))
    return { name: 'scroll', input: { direction: /^sobe|up|cima/.test(n) ? 'up' : 'down', amount: !m[1] ? 'page' : /pouco|bocado|little|bit/.test(m[1]) ? 'little' : 'end' } };
  if ((m = /^(?:(?:mexe|move|poe) (?:o rato|the mouse) )?(?:(um pouco|um bocadinho|a little|muito|a lot) )?(?:mais )?(?:para )?(?:a |o )?(esquerda|direita|cima|baixo|left|right|up|down)$/.exec(n)) && /mais|para|rato|mouse|little|lot|pouco|muito/.test(n))
    return { name: 'move_mouse', input: { direction: { esquerda: 'left', direita: 'right', cima: 'up', baixo: 'down' }[m[2]] || m[2], pixels: /pouco|bocadinho|little/.test(m[1] || '') ? 40 : /muito|lot/.test(m[1] || '') ? 350 : 120 } };
  if ((m = /^(?:(?:o )?(?:numero|number) )?(\d{1,2}|[a-z]+)$/.exec(n)) && (NUM[m[1]] || /^\d/.test(m[1]))) return { name: 'click', input: { number: NUM[m[1]] || Number(m[1]) } };
  if ((m = /^(?:da um |do a )?(?:clica|clicar|clique|click|carrega|tap)(?: (aqui|here))?(?: (duas vezes|twice))?(?: (?:com o botao direito|right))?(?: (?:em|no|na|on|the))*(?: (.+))?$/.exec(n) || /^(?:right|double) click(?: (?:on|the))*()()(?: (.+))?$/.exec(n))) {
    const input = {};
    if (/botao direito|right click/.test(n)) input.button = 'right';
    if (/duas vezes|twice|double click|duplo clique/.test(n)) input.double = true;
    let t = (m[3] || '').replace(/\s*(?:com o botao direito|duas vezes|twice)$/, '').replace(/^(?:em|no|na|on|o|a|the) /, '');
    const num = /^(?:o )?(?:numero|number) (\w+)$/.exec(t);
    if (num) { input.number = NUM[num[1]] || Number(num[1]) || undefined; return input.number ? { name: 'click', input } : null; }
    const ord = /^(primeir|segund|terceir|quart|quint|first|second|third|fourth|fifth)[oa]?\s+(.+)$/.exec(t);
    if (ord) { input.which = ORD[ord[1]]; t = ord[2]; }
    if (t && !/^(aqui|here)$/.test(t)) input.target = t;
    return { name: 'click', input };
  }
  return null;
}
const SOUND = [
  [/^(?:aumenta|sobe|põe mais alto|mais alto|turn up|louder|volume up)\b|(?:som|volume|música).*mais alto|turn (?:it|the (?:volume|sound|music)) up/i, 'volume_up', 5],
  [/^(?:baixa|diminui|mais baixo|turn down|quieter|volume down)\b|(?:som|volume|música).*mais baixo|turn (?:it|the (?:volume|sound|music)) down/i, 'volume_down', 5],
  [/^(?:tira o som|silencia|silêncio|mute|unmute|volta a pôr o som)/i, 'mute_toggle', 1],
  [/^(?:próxima|passa à frente|passa a música|(?:música|canção) seguinte|next(?: song| track)?$|skip)/i, 'next_track', 1],
  [/^(?:música anterior|canção anterior|previous(?: song| track)?$)/i, 'previous_track', 1],
  [/^(?:pausa|para a música|continua a música|põe a música|pause|resume|play(?: the)? music)/i, 'play_pause', 1],
];
const SITE = /^(?:(?:site|página)\s+(?:do|da|de)?\s*)?((?:https?:\/\/)?[\w-]+(?:\.[\w-]+)*\.(?:com|pt|org|net|io|gov|edu|tv|app|dev|br|uk)(?:\/\S*)?)$/i;
const SPLIT = /\s*(?:[,;]\s*(?:e|and|then|depois)?|\s(?:e|and)(?: depois| then)?)\s+(?=(?:abre|abrir|fecha|minimiza|procura|pesquisa|mostra|aumenta|baixa|sobe|open|close|minimize|search|show|turn|play|pausa|pause)\b)/i;
const YES = /^(?:sim|yes|yeah|claro|isso|certo|exato|podes|pode ser|ok|okay|sure|confirmo)\b/i;

// Plugins incluídos, sem IA.
const UNIT = { s: 1, m: 60, h: 3600 };
function plugin(s, raw) {
  let m;
  if ((m = /^(?:põe|poe|mete|inicia|começa|set|start)?\s*(?:um |a |an )?(?:temporizador|alarme|timer)\s+(?:de|para|daqui a|for|in)\s+(.+)$/i.exec(s) || /^(?:lembra-me|avisa-me|remind me|tell me)\s+(?:daqui a|dentro de|in)\s+(.+)$/i.exec(s))) {
    const re = /^(?:(?:e|and)\s+)?(\d+|[\p{L}]+)\s*(segundos?|seconds?|s|minutos?|minutes?|min|horas?|hours?|h)(?=\s|$)\s*/iu;
    let rest = m[1], secs = 0, part;
    while ((part = re.exec(rest))) {
      const n = /^\d/.test(part[1]) ? Number(part[1]) : NUM[norm(part[1])] || (/^(half|meia)$/i.test(part[1]) ? 0.5 : 0);
      if (!n) break;
      secs += n * UNIT[part[2][0].toLowerCase()]; rest = rest.slice(part[0].length);
      const half = /^e meia(?=\s|$)\s*/i.exec(rest); if (half) { secs += UNIT[part[2][0].toLowerCase()] / 2; rest = rest.slice(half[0].length); }
    }
    const label = rest.replace(/^(?:para|de|que|for|to|that)\s+/i, '').trim();
    if (secs) return { name: 'timer', input: { action: 'start', seconds: Math.round(secs), ...(label ? { label } : {}) } };
  }
  if (/^(?:cancela|apaga|para|cancel|stop) (?:o |the )?(?:temporizador|alarme|timer)$/i.test(s)) return { name: 'timer', input: { action: 'cancel' } };
  if (/^(?:quanto (?:tempo )?falta|how (?:long|much time) (?:is )?left)\b/i.test(s) || /^(?:que|quais|what) (?:temporizadores|timers)\b/i.test(s)) return { name: 'timer', input: { action: 'list' } };
  if ((m = /^(?:(?:toma|guarda|cria|escreve|faz|adiciona)(?:-me)? (?:uma )?nota|anota|aponta|nota|(?:take|save|add|make|write)(?: me)? a note|note(?: down)?)(?:\s+(?:que|de que|de(?=\s+\S+[aeiô]r\b)|a dizer(?: que)?|that|saying))?\s*[:,]?\s+(.+)$/i.exec(s))) return { name: 'notes', input: { action: 'add', text: m[1] } };
  if (/^(?:(?:lê|le|mostra|diz)(?:-me)? (?:as )?(?:minhas )?notas|que notas tenho|quais são as minhas notas|(?:read|show)(?: me)? my notes|what are my notes)$/i.test(s)) return { name: 'notes', input: { action: 'list' } };
  if ((m = /^(?:apaga|elimina|delete) (?:a |the )?(?:nota|note)\s+(?:de |do |da |sobre |about )?(.+)$/i.exec(s))) return { name: 'notes', input: { action: 'delete', text: m[1] } };
  if ((m = /^(?:(?:que|como (?:está|vai estar) o|qual (?:é )?(?:a previsão d)?o)\s*tempo(?: (?:faz|está|vai fazer|vai estar))?|(?:what(?:'s| is) the|how(?:'s| is) the) weather(?: like)?|vai chover)\b\s*(hoje|amanhã|today|tomorrow)?\s*(?:em|no|na|in)\s+(.+?)(?:\s+(hoje|amanhã|agora|today|tomorrow|now))?$/i.exec(s)))
    return { name: 'get_weather', input: { place: clean(m[2]), day: /amanhã|tomorrow/i.test(`${m[1]} ${m[3]}`) ? 1 : 0 } };
  if ((m = /^(?:põe|poe|toca|play)\s+(.+?)\s+(?:no|on)\s+youtube$/i.exec(s))) return { name: 'play_youtube', input: { query: clean(m[1]) } };
  if (/^(?:que música é esta|o que (?:é que )?está a tocar|what(?:'s| is) (?:playing|this song))$/i.test(s)) return { name: 'spotify_now_playing', input: {} };
  return null;
}

let waiting = []; // ordens à espera de um "sim"
function one(raw) {
  const s = raw.trim().replace(/[.!?…]+$/, '').replace(LEAD, '').trim();
  let m;
  // Um "sim" repete a ordem que ficou à espera de confirmação.
  if (waiting.length && YES.test(s) && s.split(/\s+/).length <= 5) return { name: 'confirm' };
  if (V.unname.test(s)) return { name: 'forget_user_name', input: {} };
  if (V.who.test(s)) return { name: 'get_user_name', input: {} };
  if ((m = V.name.exec(s)) && !/\?\s*$/.test(raw)) return { name: 'set_user_name', input: { name: m[1].replace(/[,\s]+(?:por favor|please)$/i, '') } };
  if ((m = V.wake.exec(s))) return { name: 'set_wake_phrase', input: { phrase: clean(m[1]) } };
  if (V.time.test(s)) return { name: 'current_time', input: {} };
  if ((m = V.remember.exec(s))) return { name: 'remember', input: { fact: clean(m[1]) } };
  if ((m = V.about.exec(s)) && !/\?\s*$/.test(raw)) return { name: 'remember', input: { fact: m[1].trim() } };
  const p = plugin(s, raw) || reminderOrder(s) || pcOrder(s) || statusOrder(s) || gamingOrder(s) || translatorOrder(s);
  if (p) return p;
  const c = control(s);
  if (c) return c;
  for (const [re, action, steps] of SOUND) if (re.test(s)) return { name: 'media_control', input: { action, steps } };
  if ((m = V.search.exec(s))) return { name: 'show_search_results', input: { query: clean(m[1]), site: /map/i.test(m[2]) ? 'maps' : m[2].toLowerCase() } };
  if ((m = V.minimize.exec(s))) return { name: 'minimize_app', input: { name: clean(m[1]) } };
  if ((m = V.close.exec(s))) return { name: 'close_app', input: { name: clean(m[1]) } };
  if ((m = V.open.exec(s))) {
    const min = /[\s,]+(?:minimizad[oa]|minimized|em segundo plano|in the background)$/i;
    const admin = /[\s,]+(?:(?:como|em(?: modo)?|no modo|as|in)\s+)?(?:an?\s+)?admin(?:istrador|istrator)?(?:\s+mode)?$/i;
    const target = clean(m[1]), name = clean(target.replace(min, '').replace(admin, ''));
    const web = /^(?:(?:uma |a )?(?:nova )?(?:aba|separador|página|site|tab|page)\s+(?:do|da|de|com o|with|of)?\s*)?(?:o |the )?(youtube|google|wikipedia|twitch)(?:\s+(?:no|in|on)\s+(?:(meu|my)\s+|teu\s+|your\s+)?(?:chrome|navegador|browser))?$/i.exec(name);
    if (web) return { name: 'open_website', input: { url: `https://www.${web[1].toLowerCase()}.${/wikipedia/i.test(web[1]) ? 'org' : /twitch/i.test(web[1]) ? 'tv' : 'com'}/`, ...(web[2] ? { browser: 'chrome' } : {}) } };
    if (SITE.test(name)) return { name: 'open_website', input: { url: SITE.exec(name)[1] } };
    if (name.split(/\s+/).length <= 5) return { name: 'open_app', input: { name, ...(admin.test(target) ? { how: 'admin' } : min.test(target) ? { how: 'minimized' } : {}) } };
  }
  return null;
}
// Lista de ordens, ou null se for conversa para a IA.
function parseCommands(text) {
  const typed = dictated(text);
  if (typed) return [typed];
  const all = text.split(SPLIT).filter((p) => p?.trim()).map((p) => one(p));
  if (!all.length || all.some((c) => !c)) { waiting = []; return null; }
  return all;
}

const SAY = {
  pt: {
    open_app: 'Já está, {0} está aberto.', close_app: 'Fechei {0}.', minimize_app: 'Minimizei {0}.', open_website: 'Abri {0}.', show_search_results: 'Tens {0} no ecrã.', media_control: 'Feito.',
    set_wake_phrase: 'Feito. A partir de agora chama-me com {0}.', remember: 'Fica guardado.', open_file: 'Já está, {0} está aberto.', move_file: 'Já mudei {0} de pasta.', trash_file: '{0} está na Reciclagem.', click: 'Feito.', show_numbers: 'Diz-me o número.', type_text: 'Escrito.', press_key: 'Feito.', move_mouse: 'Feito.', scroll: 'Feito.',
    confirmreal: 'Este programa só aceita com o teu rato ou teclado verdadeiros, e isso interrompe-te por um momento. Posso usá-los?', changed: 'A página mudou entretanto, por isso não cliquei. Repete, por favor.', nochrome: 'A minha janela do Chrome não está aberta. Diz-me que site abrir.', notarget: 'Onde queres que clique?', noselection: 'Não há nada selecionado para copiar.', closed: 'A minha janela do Chrome foi fechada.', slow: 'A página não responde.', dialog: 'A página está a mostrar um aviso. Responde-lhe tu na minha janela do Chrome.',
    confirmdo: 'Posso mesmo fazer isto: {0}?', forbidden: 'Desligaste isso nas Permissões, em Definições.', pluginoff: 'O plugin {0} está desligado. Podes ligá-lo em Plugins.', pluginfail: 'O plugin {0} não respondeu.', noplace: 'Não encontrei essa terra. Qual é?', nonote: 'Não sei bem qual é a nota. Diz-me mais palavras dela.', notimer: 'Não há nenhum temporizador.', badtime: 'Esse tempo não dá. Pode ir de um segundo a sete dias.', play_youtube: 'Abri {0} no YouTube, na minha janela.',
    pick: 'Pus números no ecrã. Qual é?', nonumber: 'Esse número não está no ecrã.', confirmclick: 'Isto pode enviar, comprar ou apagar alguma coisa: {0}. Queres mesmo?', secret: 'Palavras-passe e cartões, só tu é que escreves.', nofield: 'O cursor não está num sítio para escrever. Diz-me primeiro onde clicar.', elevated: 'Essa janela está como administrador, não a posso controlar.', private: 'Essa é uma janela de segurança do Windows. Tens de ser tu.', nowindow: 'Não há nenhuma janela aberta para controlar.', nothing: 'Não encontrei nada onde clicar.', covered: 'Há alguma coisa a tapar esse sítio.', notfront: 'A janela mudou, por isso parei.', stopped: 'Parei.', set_user_name: 'Prazer, {0}. Vou lembrar-me do teu nome.', forget_user_name: 'Já esqueci o teu nome.', get_user_name: 'Chamas-te {0}.', open_admin: 'Já está, {0} está aberto como administrador.',
    badname: 'Não percebi o nome. Podes repetir?', noname: 'Ainda não me disseste o teu nome.', noadmin: 'Só abro como administrador se mo pedires.', declined: 'Está bem, não abri {0}.', cantadmin: '{0} não pode ser aberto como administrador.',
    notopen: '{0} não está aberto.', notfound: 'Não encontrei {0} neste PC.', hung: '{0} não responde. Queres que force o fecho? Podes perder o que não guardaste.', stillopen: 'Pedi a {0} para fechar, mas ainda está aberto. Vê se te pergunta alguma coisa no ecrã.',
    protected: '{0} faz parte do Windows, não o posso forçar a fechar.', confirmwake: 'Percebi {0}. É isso?', badphrase: 'Essa frase é curta demais. Diz uma com pelo menos cinco letras.', network: 'Para isso preciso de internet, e agora não consigo ligar-me.', nomemory: 'Isso não guardo.', other: 'Não consegui fazer isso com {0}.',
  },
  en: {
    open_app: 'Done, {0} is open.', close_app: 'Closed {0}.', minimize_app: 'Minimized {0}.', open_website: 'Opened {0}.', show_search_results: '{0} is on your screen.', media_control: 'Done.',
    set_wake_phrase: 'Done. From now on, call me with {0}.', remember: "I'll remember that.", open_file: 'Done, {0} is open.', move_file: 'Moved {0}.', trash_file: '{0} is in the Recycle Bin.', click: 'Done.', show_numbers: 'Tell me the number.', type_text: 'Typed.', press_key: 'Done.', move_mouse: 'Done.', scroll: 'Done.',
    confirmreal: 'This program only accepts it with your real mouse or keyboard, which interrupts you for a moment. May I use them?', changed: 'The page changed meanwhile, so I did not click. Please say it again.', nochrome: 'My Chrome window is not open. Tell me which site to open.', notarget: 'Where should I click?', noselection: 'Nothing is selected to copy.', closed: 'My Chrome window was closed.', slow: 'The page is not answering.', dialog: 'The page is showing a message. Please answer it in my Chrome window.',
    confirmdo: 'May I really do this: {0}?', forbidden: 'You turned that off in Settings, under Permissions.', pluginoff: 'The {0} plugin is off. You can turn it on in Plugins.', pluginfail: 'The {0} plugin did not respond.', noplace: "I couldn't find that town. Which one is it?", nonote: "I'm not sure which note. Tell me more of its words.", notimer: 'There is no timer.', badtime: 'That time does not work. It can be from one second to seven days.', play_youtube: 'Opened {0} on YouTube, in my window.',
    pick: 'I put numbers on screen. Which one?', nonumber: "That number isn't on screen.", confirmclick: 'This may send, buy or delete something: {0}. Are you sure?', secret: 'Only you type passwords and card numbers.', nofield: "The cursor isn't in a text field. Tell me where to click first.", elevated: "That window runs as administrator, so I can't control it.", private: 'That is a Windows security window. You have to do it.', nowindow: 'There is no open window to control.', nothing: "I couldn't find anything to click.", covered: 'Another window is covering that spot.', notfront: 'The window changed, so I stopped.', stopped: 'Stopped.', set_user_name: "Nice to meet you, {0}. I'll remember your name.", forget_user_name: "I've forgotten your name.", get_user_name: 'Your name is {0}.', open_admin: 'Done, {0} is open as administrator.',
    badname: "I didn't catch the name. Can you repeat it?", noname: "You haven't told me your name yet.", noadmin: 'I only open things as administrator when you ask.', declined: "Okay, I didn't open {0}.", cantadmin: "{0} can't be opened as administrator.",
    notopen: "{0} isn't open.", notfound: "I couldn't find {0} on this PC.", hung: '{0} is not responding. Should I force it to close? You may lose unsaved work.', stillopen: 'I asked {0} to close, but it is still open. Check if it is asking you something.',
    protected: "{0} is part of Windows, so I can't force it to close.", confirmwake: 'I heard {0}. Is that right?', badphrase: 'That phrase is too short. Use at least five letters.', network: "I need the internet for that, and I can't connect right now.", nomemory: "I don't save that.", other: "I couldn't do that with {0}.",
  },
};
async function runCommands(commands, runTool, lang, info = {}) { // info.by: que IA ajudou, se alguma
  const say = SAY[lang === 'en' ? 'en' : 'pt'];
  const out = [], details = [];
  const again = waiting;
  waiting = [];
  for (const c of commands.flatMap((x) => (x.name === 'confirm' ? again : [x]))) {
    const r = await runTool(c.name, c.input);
    if (r.error && ['hung', 'confirmwake', 'confirmclick', 'confirmreal', 'confirmdo', 'confirmsend'].includes(r.code)) waiting.push(r.again || c);
    if (r.details) details.push(r.details); if (r.by) info.by = r.by;
    if (r.say) { out.push(r.say[lang === 'en' ? 'en' : 'pt']); continue; }
    if (c.name === 'current_time') { out.push(new Date().toLocaleString(lang === 'en' ? 'en-GB' : 'pt-PT', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) + '.'); continue; }
    const what = r.phrase || r.label || c.input.name || c.input.query || c.input.url || c.input.phrase || '';
    out.push((say[r.error ? r.code || 'other' : r.action || c.name] || say.other).replace('{0}', what));
  }
  return out.join(' ') + (details.length ? `\f${details.join('\n')}` : ''); // depois do \f: só no ecrã
}
// Um "sim" a uma pergunta feita sem a IA também se resolve sem ela. Qualquer outra frase desiste.
function answer(text) { if (waiting.length && YES.test(text.trim()) && text.trim().split(/\s+/).length <= 5) return [{ name: 'confirm' }]; waiting = []; return null; }
module.exports = { parseCommands, runCommands, answer, parsePlugin: plugin };
