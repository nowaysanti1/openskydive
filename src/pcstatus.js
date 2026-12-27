'use strict';
// "Porque é que o PC está lento?" Mede, explica em palavras simples e não fecha nada.
const { norm } = require('./text');
const GB = 1024 ** 3;
const statusDefinitions = [{ name: 'pc_status', description: 'Measure how the PC is doing right now: processor, memory, disk and the heaviest apps. Use it when the user says the PC is slow, or asks what is using memory, processor or disk space. It only reads. Never close an app because of it unless the user then asks for that.',
  parameters: { type: 'object', properties: { focus: { type: 'string', enum: ['general', 'memory', 'cpu', 'disk'] } }, required: [], additionalProperties: false } }];
// Peças do Windows: não se fecham, por isso não se apontam como coisa a fechar.
const WINDOWS = new Set(['explorer', 'applicationframehost', 'dwm', 'csrss', 'winlogon', 'wininit', 'services', 'lsass', 'smss', 'svchost', 'sihost', 'shellexperiencehost', 'startmenuexperiencehost', 'searchhost', 'searchindexer', 'textinputhost', 'system', 'memory compression', 'registry', 'msmpeng', 'nissrv', 'mpdefendercoreservice', 'securityhealthservice', 'audiodg', 'wmiprvse', 'spoolsv', 'fontdrvhost', 'ctfmon', 'taskhostw', 'runtimebroker', 'tiworker', 'trustedinstaller', 'wudfhost', 'dllhost', 'conhost', 'vmmem']);
const DEFENDER = new Set(['msmpeng', 'nissrv', 'mpdefendercoreservice']), UPDATE = new Set(['tiworker', 'trustedinstaller']);
const mine = (a) => /^openskydive$/i.test(a.name);
const nameOf = (a, en) => (mine(a) ? (en ? 'me, OpenSkydive' : 'eu, o OpenSkydive') : (a.label && a.label.length <= 40 ? a.label : a.name).replace(/\.exe$/i, ''));

function describe(s, focus = 'general') {
  const used = Math.round(100 * (1 - s.free / s.total)), apps = s.apps.filter((a) => !WINDOWS.has(a.name.toLowerCase()));
  const heavy = [...apps].sort((a, b) => b.memory - a.memory).filter((a) => a.memory > 0.15 * GB).slice(0, 3), busy = [...apps].sort((a, b) => b.cpu - a.cpu).filter((a) => a.cpu >= 10).slice(0, 2);
  const low = s.space < 5 * GB || s.space < s.size * 0.05;
  const guard = s.apps.find((a) => DEFENDER.has(a.name.toLowerCase()) && a.cpu >= 10), update = s.apps.find((a) => UPDATE.has(a.name.toLowerCase()) && a.cpu >= 8);
  const make = (en) => {
    const num = (v) => (en ? String(v) : String(v).replace('.', ',')), size = (b) => (b >= 0.95 * GB ? `${num(Math.round((b / GB) * 10) / 10)} GB` : `${Math.round(b / 1048576)} MB`);
    const list = (l) => (l.length < 2 ? l.join('') : `${l.slice(0, -1).join(', ')} ${en ? 'and' : 'e'} ${l.at(-1)}`);
    const mem = list(heavy.map((a) => `${nameOf(a, en)} (${size(a.memory)})`)), cpu = list(busy.map((a) => `${nameOf(a, en)} (${a.cpu}%)`));
    const space = en ? `${size(s.space)} free on drive ${s.drive}` : `${size(s.space)} livres no disco ${s.drive}`;
    if (focus === 'disk') return en ? `There are ${space}, out of ${size(s.size)}.${low ? ' That is very little, and it can slow the PC down.' : ''}` : `Há ${space}, de ${size(s.size)}.${low ? ' É muito pouco e pode deixar o PC lento.' : ''}`;
    if (focus === 'memory') return en ? `Memory is ${used}% full: ${size(s.total - s.free)} of ${size(s.total)}.${mem ? ` Using the most: ${mem}.` : ''}` : `A memória está a ${used}%: ${size(s.total - s.free)} de ${size(s.total)}.${mem ? ` Quem gasta mais: ${mem}.` : ''}`;
    if (focus === 'cpu') return en ? `The processor is at ${s.cpu}%.${cpu ? ` Using the most: ${cpu}.` : ' No program stands out.'}` : `O processador está a ${s.cpu}%.${cpu ? ` Quem gasta mais: ${cpu}.` : ' Nenhum programa se destaca.'}`;
    const why = [];
    if (used >= 85) why.push(en ? `memory is almost full, at ${used}%${mem ? `. Using the most: ${mem}` : ''}` : `a memória está quase cheia, a ${used}%${mem ? `. Quem gasta mais: ${mem}` : ''}`);
    if (s.cpu >= 80) why.push(en ? `the processor is at ${s.cpu}%${cpu ? `, mostly because of ${cpu}` : ''}` : `o processador está a ${s.cpu}%${cpu ? `, sobretudo por causa de ${cpu}` : ''}`);
    if (s.busy >= 85) why.push(en ? `the disk is working at ${s.busy}%` : `o disco está a trabalhar a ${s.busy}%`);
    if (low) why.push(en ? `there is little space: ${space}` : `há pouco espaço: ${space}`);
    if (guard) why.push(en ? 'the antivirus is scanning, and that ends by itself' : 'o antivírus está a fazer uma verificação, que acaba sozinha');
    if (update) why.push(en ? 'Windows is installing updates, and that ends by itself' : 'o Windows está a instalar atualizações, o que acaba sozinho');
    const old = s.hours >= 24 * 7 ? (en ? ` The PC has been on for ${Math.round(s.hours / 24)} days; restarting it may help.` : ` O PC está ligado há ${Math.round(s.hours / 24)} dias; reiniciá-lo pode ajudar.`) : '';
    if (!why.length) return en ? `Right now nothing is overloaded: processor at ${s.cpu}%, memory at ${used}%, and ${space}.${mem ? ` The largest programs are ${mem}.` : ''}${old} If it gets slow, ask me at that moment.` : `Agora nada está sobrecarregado: processador a ${s.cpu}%, memória a ${used}% e ${space}.${mem ? ` Os programas maiores são ${mem}.` : ''}${old} Se ficar lento, pergunta-me nessa altura.`;
    const cap = (t) => t[0].toUpperCase() + t.slice(1), other = apps.find((a) => (used >= 85 && heavy.includes(a) || s.cpu >= 80 && busy.includes(a)) && !mine(a));
    return `${en ? 'I found this:' : 'Encontrei isto:'} ${why.map((t, i) => (i ? cap(t) : t)).join('. ')}.${other ? (en ? ` If you don't need it, say "close ${nameOf(other, en)}". I haven't closed anything.` : ` Se não precisares dele, diz "fecha ${nameOf(other, en)}". Não fechei nada.`) : ''}${old}`;
  };
  return { used, say: { pt: make(false), en: make(true) }, label: `CPU ${s.cpu}% · RAM ${used}%` };
}
const PATIENCE = 12_000; // num PC muito ocupado, medir também demora: não deixa a pessoa pendurada
function createPcStatus({ helper, patience = PATIENCE }) {
  return { async pc_status({ focus } = {}) {
    let clock; const s = await Promise.race([helper.call('status', { ms: 1000 }), new Promise((r) => { clock = setTimeout(r, patience, null); })]).finally(() => clearTimeout(clock));
    if (!s) return { error: true, code: 'toobusy', text: 'The PC is so busy that measuring took too long. Tell the user to wait a minute and ask again, or to open Task Manager with Ctrl+Shift+Esc.', say: { pt: 'O PC está tão ocupado que nem consegui medir a tempo. Espera um minuto e pergunta outra vez, ou abre o Gestor de Tarefas com Ctrl, Shift e Esc.', en: "The PC is so busy that I couldn't measure it in time. Wait a minute and ask again, or open Task Manager with Ctrl, Shift and Esc." } };
    const d = describe(s, ['memory', 'cpu', 'disk'].includes(focus) ? focus : 'general');
    return { text: `${d.say.en}\nHeaviest apps: ${s.apps.filter((a) => !WINDOWS.has(a.name.toLowerCase())).map((a) => `${nameOf(a, true)} ${Math.round(a.memory / 1048576)} MB, CPU ${a.cpu}%`).join('; ')}. You have not closed anything; only do it if the user asks.`, label: d.label, say: d.say };
  } };
}
const PC = '(?:o |the |my |meu |este |this )*(?:pc|computador|computer|portatil|laptop|windows)';
const ORDERS = [
  [new RegExp(`^(?:(?:porque|porque e que|por que|why|why is|why s) )?(?:${PC} )?(?:esta |is )?(?:${PC} )?(?:esta |is )?(?:a ficar |a andar )?(?:tao |muito |so |very |really |running )*(?:lento|devagar|slow)(?: hoje| agora| today| now)?$`), 'general', PC],
  [new RegExp(`^(?:como (?:esta|anda|vai) ${PC}|(?:qual e o |ver o |mostra o |diz me o )?estado d[oe] ${PC}|how (?:is|s) ${PC}(?: doing)?|(?:show me the )?${PC} status)$`), 'general'],
  [/^(?:o que(?: e que)?|que programas?|quem) (?:esta a |estao a )?(?:gasta|gastar|gastam|usa|usar|usam|ocupa|ocupar|ocupam)(?: mais)?(?: a)? (?:memoria|ram)$|^what (?:is|s) (?:using|eating)(?: up)?(?: all)?(?: my| the)? (?:memory|ram)$|^(?:quant[ao]|how much) (?:memoria|ram|memory) .*(?:usar|uso|usada|gasta|livre|ocupada|used|using|free|left)(?: [a-z]+){0,2}$/, 'memory'],
  [/^(?:o que(?: e que)?|que programas?|quem) (?:esta a |estao a )?(?:gasta|gastar|gastam|usa|usar|usam)(?: mais)?(?: o)? (?:processador|cpu)$|^what (?:is|s) (?:using|eating)(?: up)?(?: all)?(?: my| the)? (?:processor|cpu)$/, 'cpu'],
  [/^quanto espaco (?:tenho|ha|resta|sobra)(?: livre)?(?: (?:no|em) (?:disco|pc|computador))?(?: livre)?$|^how much (?:disk |free )?space (?:do i have|is there|is left)(?: left)?(?: on (?:my |the )?(?:disk|pc|computer|drive))?$/, 'disk'],
];
function statusOrder(text) {
  const n = norm(text).replace(/\s+/g, ' ').trim();
  for (const [re, focus, need] of ORDERS) if (re.test(n) && (!need || new RegExp(`(?:^| )(?:pc|computador|computer|portatil|laptop|windows)(?: |$)`).test(n))) return { name: 'pc_status', input: focus === 'general' ? {} : { focus } };
  return null;
}
module.exports = { createPcStatus, statusDefinitions, statusOrder, describe, WINDOWS };
