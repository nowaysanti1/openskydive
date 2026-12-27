'use strict';
// Tudo o que ele sabe fazer, num só sítio: daqui saem a lista ao escrever "/", o /ajuda e a página "O que posso dizer".
// cmd: nomes depois da barra (o primeiro de cada língua é o que se mostra). say: exemplos ditos. slash: exemplos escritos. perm: grupo nas Permissões. plugin: tem de estar ligado.
const FEATURES = [
  { id: 'pc', perm: 'pc', cmd: { pt: ['pc', 'computador', 'volume', 'brilho'], en: ['pc', 'computer', 'volume', 'brightness'] }, title: { pt: 'Controlar o PC', en: 'Control the PC' },
    desc: { pt: 'Volume geral ou de um programa, brilho, captura do ecrã, bloquear e desligar', en: 'Volume for the PC or one program, brightness, screenshots, lock and shut down' },
    say: { pt: ['Põe o volume a 30', 'Baixa o volume do Spotify', 'Aumenta o brilho', 'Tira uma captura do ecrã', 'Bloqueia o PC', 'Desliga o PC'], en: ['Set the volume to 30', 'Turn down the volume of Spotify', 'Raise the brightness', 'Take a screenshot', 'Lock the PC', 'Shut down the PC'] },
    slash: { pt: ['/pc volume 30', '/pc volume spotify 20', '/pc brilho 60', '/pc captura', '/pc bloquear', '/pc suspender', '/pc reiniciar', '/pc desligar', '/pc cancelar'], en: ['/pc volume 30', '/pc volume spotify 20', '/pc brightness 60', '/pc screenshot', '/pc lock', '/pc sleep', '/pc restart', '/pc shutdown', '/pc cancel'] } },
  { id: 'status', cmd: { pt: ['estado', 'desempenho'], en: ['status', 'performance'] }, title: { pt: 'Estado do PC', en: 'PC status' },
    desc: { pt: 'Porque está lento, e que programas pesam mais. Só fecha se mandares', en: 'Why it is slow and which programs weigh the most. Only closes them if you say so' },
    say: { pt: ['Porque é que o PC está lento?', 'O que está a gastar a memória?', 'Quanto espaço tenho no disco?'], en: ['Why is my PC slow?', 'What is using my memory?', 'How much disk space do I have?'] },
    slash: { pt: ['/estado', '/estado memória', '/estado processador', '/estado disco'], en: ['/status', '/status memory', '/status processor', '/status disk'] } },
  { id: 'gaming', cmd: { pt: ['gaming', 'jogo', 'jogar'], en: ['gaming', 'game'] }, title: { pt: 'Modo Gaming', en: 'Gaming mode' },
    desc: { pt: 'Liberta memória e fica discreto enquanto jogas', en: 'Frees memory and stays out of the way while you play' },
    say: { pt: ['Liga o modo gaming', 'Sai do modo gaming'], en: ['Turn on gaming mode', 'Turn off gaming mode'] },
    slash: { pt: ['/gaming', '/gaming sair'], en: ['/gaming', '/gaming off'] } },
  { id: 'translate', cmd: { pt: ['traduzir', 'tradutor'], en: ['translate', 'translator'] }, title: { pt: 'Tradutor', en: 'Translator' },
    desc: { pt: 'Diz em inglês o que ouve em português, e ao contrário', en: 'Says in English what it hears in Portuguese, and the other way round' },
    say: { pt: ['Liga o modo tradutor', 'Como se diz bom dia em inglês?', 'Para de traduzir'], en: ['Turn on translator mode', 'How do you say good morning in Portuguese?', 'Stop translating'] },
    slash: { pt: ['/traduzir', '/traduzir onde é a estação?', '/traduzir sair'], en: ['/translate', '/translate where is the station?', '/translate off'] } },
  { id: 'files', perm: 'files', cmd: { pt: ['ficheiros', 'ficheiro', 'documentos'], en: ['files', 'file', 'documents'] }, title: { pt: 'Ficheiros', en: 'Files' },
    desc: { pt: 'Procura, abre e resume os teus ficheiros', en: 'Finds, opens and summarizes your files' },
    say: { pt: ['Procura o PDF de física da semana passada', 'Abre o último documento', 'Resume o 2', 'Manda o 3 para a Reciclagem'], en: ['Find the physics PDF from last week', 'Open the latest document', 'Summarize number 2', 'Send number 3 to the Recycle Bin'] },
    slash: { pt: ['/ficheiros física pdf', '/ficheiros abre o último pdf', '/ficheiros resume o 1'], en: ['/files physics pdf', '/files open the latest pdf', '/files summarize 1'] } },
  { id: 'reminder', perm: 'reminders', plugin: 'reminders', cmd: { pt: ['lembrete', 'lembretes', 'lembrar'], en: ['reminder', 'reminders', 'remind'] }, title: { pt: 'Lembretes', en: 'Reminders' },
    desc: { pt: 'Lembra-te num dia e hora, uma vez ou sempre', en: 'Reminds you on a day and time, once or repeating' },
    say: { pt: ['Lembra-me amanhã às 9 de estudar', 'Lembra-me todas as sextas às 17 de regar as plantas', 'Que lembretes tenho?', 'Apaga o lembrete de estudar'], en: ['Remind me tomorrow at 9 to study', 'Remind me every Friday at 5pm to water the plants', 'What reminders do I have?', 'Delete the reminder to study'] },
    slash: { pt: ['/lembrete amanhã às 9 estudar', '/lembrete todos os dias às 20 tomar o comprimido', '/lembrete apagar estudar', '/lembrete lista'], en: ['/reminder tomorrow at 9 study', '/reminder every day at 8pm take the pill', '/reminder delete study', '/reminder list'] } },
  { id: 'alarm', perm: 'reminders', plugin: 'reminders', cmd: { pt: ['alarme', 'despertador', 'acordar'], en: ['alarm', 'wake'] }, title: { pt: 'Alarmes', en: 'Alarms' },
    desc: { pt: 'Toca até o parares, durante um minuto no máximo', en: 'Rings until you stop it, for one minute at most' },
    say: { pt: ['Acorda-me amanhã às 7', 'Põe um alarme para as 18:30'], en: ['Wake me up tomorrow at 7', 'Set an alarm for 6:30 pm'] },
    slash: { pt: ['/alarme amanhã às 7', '/alarme nos dias úteis às 7:15'], en: ['/alarm tomorrow at 7', '/alarm on weekdays at 7:15'] } },
  { id: 'timer', plugin: 'timers', cmd: { pt: ['temporizador', 'cronometro', 'contagem'], en: ['timer', 'countdown'] }, title: { pt: 'Temporizadores', en: 'Timers' },
    desc: { pt: 'Conta o tempo e avisa', en: 'Counts down and tells you' },
    say: { pt: ['Temporizador de 10 minutos', 'Quanto tempo falta?', 'Cancela o temporizador'], en: ['Timer for 10 minutes', 'How much time is left?', 'Cancel the timer'] },
    slash: { pt: ['/temporizador 10 minutos massa', '/temporizador cancelar'], en: ['/timer 10 minutes pasta', '/timer cancel'] } },
  { id: 'open', perm: 'open', cmd: { pt: ['abrir', 'abre'], en: ['open'] }, title: { pt: 'Abrir programas e sites', en: 'Open programs and sites' },
    desc: { pt: 'Abre um programa ou um site', en: 'Opens a program or a site' },
    say: { pt: ['Abre o Spotify', 'Abre a calculadora minimizada', 'Abre a Wikipédia'], en: ['Open Spotify', 'Open the calculator minimized', 'Open Wikipedia'] },
    slash: { pt: ['/abrir calculadora', '/abrir wikipedia.org'], en: ['/open calculator', '/open wikipedia.org'] } },
  { id: 'close', perm: 'close', cmd: { pt: ['fechar', 'fecha'], en: ['close'] }, title: { pt: 'Fechar e minimizar programas', en: 'Close and minimize programs' },
    desc: { pt: 'Fecha um programa, sem perder o que não guardaste', en: 'Closes a program without losing unsaved work' },
    say: { pt: ['Fecha a calculadora', 'Minimiza o Spotify'], en: ['Close the calculator', 'Minimize Spotify'] }, slash: { pt: ['/fechar calculadora'], en: ['/close calculator'] } },
  { id: 'search', perm: 'open', cmd: { pt: ['procurar', 'pesquisar', 'google'], en: ['search', 'google'] }, title: { pt: 'Procurar na internet', en: 'Search the web' },
    desc: { pt: 'Mostra os resultados do Google', en: 'Shows Google results' },
    say: { pt: ['Procura receitas de bacalhau no Google', 'Quem ganhou o jogo ontem?'], en: ['Search cod recipes on Google', 'Who won the game yesterday?'] }, slash: { pt: ['/procurar receitas de bacalhau'], en: ['/search cod recipes'] } },
  { id: 'spotify', perm: 'open', plugin: 'spotify', cmd: { pt: ['spotify', 'musica'], en: ['spotify', 'music'] }, title: { pt: 'Música', en: 'Music' },
    desc: { pt: 'Diz o que está a tocar, ou procura no Spotify', en: 'Says what is playing, or searches Spotify' },
    say: { pt: ['Que música é esta?', 'Procura Mariza no Spotify', 'Passa à frente', 'Pausa'], en: ['What song is this?', 'Search Mariza on Spotify', 'Next song', 'Pause'] }, slash: { pt: ['/spotify', '/spotify Mariza'], en: ['/spotify', '/spotify Mariza'] } },
  { id: 'youtube', perm: 'open', plugin: 'youtube', cmd: { pt: ['youtube', 'video'], en: ['youtube', 'video'] }, title: { pt: 'YouTube', en: 'YouTube' },
    desc: { pt: 'Procura e abre um vídeo', en: 'Finds and opens a video' },
    say: { pt: ['Põe fado no YouTube'], en: ['Play fado on YouTube'] }, slash: { pt: ['/youtube fado'], en: ['/youtube fado'] } },
  { id: 'weather', plugin: 'weather', cmd: { pt: ['tempo', 'meteorologia'], en: ['weather'] }, title: { pt: 'Tempo', en: 'Weather' },
    desc: { pt: 'O tempo numa terra, hoje ou nos próximos dias', en: 'The weather in a town, today or in the next days' },
    say: { pt: ['Que tempo faz em Lisboa?', 'Vai chover amanhã em Faro?'], en: ["What's the weather in Lisbon?", 'What is the weather in Faro tomorrow?'] }, slash: { pt: ['/tempo Lisboa', '/tempo Faro amanhã'], en: ['/weather Lisbon', '/weather Faro tomorrow'] } },
  { id: 'notes', plugin: 'notes', cmd: { pt: ['notas', 'nota'], en: ['notes', 'note'] }, title: { pt: 'Notas', en: 'Notes' },
    desc: { pt: 'Guarda, mostra e apaga notas', en: 'Saves, shows and deletes notes' },
    say: { pt: ['Toma nota: comprar pão', 'Que notas tenho?', 'Apaga a nota do pão'], en: ['Take a note: buy bread', 'What are my notes?', 'Delete the note about bread'] }, slash: { pt: ['/notas comprar pão', '/notas', '/notas apagar pão'], en: ['/notes buy bread', '/notes', '/notes delete bread'] } },
  { id: 'time', cmd: { pt: ['horas', 'data'], en: ['time', 'date'] }, title: { pt: 'Horas e datas', en: 'Time and dates' }, desc: { pt: 'Diz o dia e a hora', en: 'Tells the day and time' },
    say: { pt: ['Que horas são?', 'Quantos dias faltam para o Natal?'], en: ['What time is it?', 'How many days until Christmas?'] }, slash: { pt: ['/horas'], en: ['/time'] } },
  { id: 'pause', cmd: { pt: ['pausa', 'silencio'], en: ['pause', 'quiet'] }, title: { pt: 'Pausa', en: 'Pause' }, desc: { pt: 'Fica calado e larga o microfone durante 15 ou 60 minutos', en: 'Stays quiet and releases the microphone for 15 or 60 minutes' },
    say: { pt: [], en: [] }, slash: { pt: ['/pausa 15', '/pausa 60', '/pausa retomar'], en: ['/pause 15', '/pause 60', '/pause resume'] } },
  { id: 'new', cmd: { pt: ['nova', 'conversa'], en: ['new', 'chat'] }, title: { pt: 'Conversa nova', en: 'New conversation' }, desc: { pt: 'Começa uma conversa do zero', en: 'Starts a fresh conversation' }, say: { pt: [], en: [] }, slash: { pt: ['/nova'], en: ['/new'] } },
  { id: 'plugins', cmd: { pt: ['plugins'], en: ['plugins'] }, title: { pt: 'Plugins', en: 'Plugins' }, desc: { pt: 'Abre a página dos plugins', en: 'Opens the plugins page' }, say: { pt: [], en: [] }, slash: { pt: ['/plugins'], en: ['/plugins'] } },
  { id: 'settings', cmd: { pt: ['definicoes', 'opcoes'], en: ['settings', 'options'] }, title: { pt: 'Definições', en: 'Settings' }, desc: { pt: 'Abre as Definições', en: 'Opens Settings' }, say: { pt: [], en: [] }, slash: { pt: ['/definicoes'], en: ['/settings'] } },
  { id: 'help', cmd: { pt: ['ajuda', 'comandos'], en: ['help', 'commands'] }, title: { pt: 'Ajuda', en: 'Help' }, desc: { pt: 'Mostra tudo o que podes dizer', en: 'Shows everything you can say' }, say: { pt: [], en: [] }, slash: { pt: ['/ajuda'], en: ['/help'] } },
  // Só por voz ou em conversa
  { id: 'control', perm: 'control', title: { pt: 'Clicar e escrever', en: 'Click and type' }, desc: { pt: 'Usa um cursor só dele. Nunca escreve palavras-passe', en: 'Uses its own pointer. It never types passwords' },
    say: { pt: ['Clica em Guardar', 'Escreve: até logo', 'Mostra os números', 'Desce a página'], en: ['Click Save', 'Type: see you later', 'Show the numbers', 'Scroll down'] } },
  { id: 'memory', perm: 'memory', title: { pt: 'O que ele sabe de ti', en: 'What it knows about you' }, desc: { pt: 'Nome e gostos, cifrados neste PC', en: 'Your name and tastes, encrypted on this PC' },
    say: { pt: ['Trata-me por Rita', 'Lembra-te de que gosto de fado', 'Esquece o meu nome'], en: ['Call me Rita', 'Remember that I like fado', 'Forget my name'] } },
];
const plainWord = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '');
const cmdName = (f, en) => f.cmd[en ? 'en' : 'pt'][0];
const featureNames = (f) => [...new Set([...f.cmd.pt, ...f.cmd.en])];
const findFeature = (word) => { const w = plainWord(word); return w ? FEATURES.find((f) => f.cmd && featureNames(f).includes(w)) || null : null; };
// Ao escrever: primeiro os nomes que começam assim, depois os que o têm no meio ou na descrição.
function matchFeatures(word, en) {
  const w = plainWord(word), all = FEATURES.filter((f) => f.cmd);
  if (!w) return all;
  const rank = (f) => (featureNames(f).some((n) => n.startsWith(w)) ? 0 : featureNames(f).some((n) => n.includes(w)) || plainWord(f.title[en ? 'en' : 'pt']).includes(w) ? 1 : 9);
  return all.map((f) => [rank(f), f]).filter(([r]) => r < 9).sort((a, b) => a[0] - b[0]).map(([, f]) => f);
}
function nearestFeature(word) {
  const w = plainWord(word); if (!w) return null;
  const far = (a, b) => { let row = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const next = [i]; for (let j = 1; j <= b.length; j++) next[j] = Math.min(next[j - 1] + 1, row[j] + 1, row[j - 1] + (a[i - 1] !== b[j - 1])); row = next; } return row[b.length]; };
  let best = null, score = 99;
  for (const f of FEATURES) if (f.cmd) for (const n of featureNames(f)) { const d = far(w, n); if (d < score) { score = d; best = f; } }
  return score <= Math.max(1, Math.ceil(w.length * 0.45)) ? best : null;
}
if (typeof module !== 'undefined') module.exports = { FEATURES, plainWord, cmdName, featureNames, findFeature, matchFeatures, nearestFeature };
