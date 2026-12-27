'use strict';
const { spawn } = require('node:child_process');
const { matchPhrase } = require('./wake');
const { norm } = require('./text');
const { createControl, controlDefinitions } = require('./control');
const { groupOf } = require('./permissions');
const { createPcControl, pcDefinitions } = require('./pccontrol');
const { createPcStatus, statusDefinitions } = require('./pcstatus');
const { gamingDefinitions, HANDS } = require('./gaming');
const { translatorDefinitions } = require('./translator');
const { createFiles, fileDefinitions } = require('./files');

// Nomes em inglês e português da mesma app: o menu Iniciar só tem um deles.
const ALIASES = [['notepad', 'bloco de notas'], ['calculator', 'calculadora'], ['settings', 'definicoes'], ['file explorer', 'explorador de ficheiros'], ['clock', 'relogio'], ['camera', 'camara'], ['photos', 'fotografias'], ['cmd', 'linha de comandos', 'command prompt', 'command line', 'consola']];


function findApp(apps, query) {
  const q = norm(query);
  if (!q) return null;
  const names = [q, ...(ALIASES.find((a) => a.includes(q)) || [])];
  const exact = names.map((n) => apps.find((a) => norm(a.name) === n)).find(Boolean); // antes de aceitar nomes parecidos
  if (exact) return exact;
  for (const n of names) { const hit = matchApp(apps, n); if (hit) return hit; }
  return null;
}

function matchApp(apps, q) {
  const list = apps
    .map((a) => ({ ...a, n: norm(a.name) }))
    .filter((a) => !/\b(uninstall|desinstalar|remover)\b/.test(a.n))
    .sort((a, b) => a.n.length - b.n.length);
  return list.find((a) => a.n === q) || list.find((a) => a.n.startsWith(q))
    || list.find((a) => ` ${a.n} `.includes(` ${q} `)) || null;
}

function webUrl(raw) {
  const text = String(raw).trim();
  const u = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) && !/^[\w.-]+:\d/.test(text) ? text : `https://${text}`);
  if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only http and https addresses are allowed');
  return u.href;
}

const obj = (properties, required = Object.keys(properties)) => ({ type: 'object', properties, required, additionalProperties: false });
const BROWSERS = ['chrome', 'edge', 'firefox', 'brave'];
const VK = { volume_up: 0xAF, volume_down: 0xAE, mute_toggle: 0xAD, play_pause: 0xB3, next_track: 0xB0, previous_track: 0xB1 };

const definitions = [
  { name: 'open_app', description: "Open an app installed on the user's Windows PC, by its Start menu name. If it is already open or minimized, its window comes to the front. If it is not found, the installed app names are returned so you can pick the right one and call again.",
    parameters: obj({ name: { type: 'string', description: 'App name, e.g. "Spotify" or "Calculadora"' }, how: { type: 'string', enum: ['front', 'minimized', 'new_window', 'admin'], description: 'minimized: only when the user asks for it to open minimized. new_window: only when they ask for another window. admin: only when the user says administrator or admin; Windows then asks them to approve, and if they decline, do not try again.' } }, ['name']) },
  { name: 'close_app', description: 'Close an open app the normal way, like the X on its window. The app may ask the user about unsaved work. If it is not responding, the result tells you to ask before forcing it.',
    parameters: obj({ name: { type: 'string' } }) },
  { name: 'minimize_app', description: 'Minimize the open windows of an app.', parameters: obj({ name: { type: 'string' } }) },
  { name: 'set_wake_phrase', description: 'Change the phrase that wakes this assistant, e.g. "hey skydive" or "hey batata". A custom phrase is not changed at first: the result tells you to repeat it and ask; after the user says yes, call again with the same phrase.',
    parameters: obj({ phrase: { type: 'string', description: 'The new phrase exactly as the user said it' } }) },
  { name: 'set_user_name', description: "Save the user's name when they tell you it, ask you to remember it, or change it. Confirm it aloud.", parameters: obj({ name: { type: 'string', description: 'Only the name' } }) },
  { name: 'forget_user_name', description: "Forget the user's name, only when they ask for that.", parameters: obj({}) },
  { name: 'open_website', description: "Open a web page in a new tab. Only when the user asks to open or see a site. By default it opens in your own Chrome window, where you can click and type without disturbing the user; it does not have the user's accounts. If they want it in their own browser or account, set browser.",
    parameters: obj({ url: { type: 'string', description: 'Full http(s) address' }, browser: { type: 'string', enum: ['openskydive', 'default', 'chrome', 'edge', 'firefox', 'brave'] } }, ['url']) },
  { name: 'show_search_results', description: "Open search results on screen: Google, YouTube, Maps, or Spotify (for a song, put title and artist in the query; it shows the song but does not press play). Only when the user wants to see results on screen; to answer a question, use web search instead.",
    parameters: obj({ query: { type: 'string' }, site: { type: 'string', enum: ['google', 'youtube', 'maps', 'spotify'] } }) },
  { name: 'media_control', description: 'Play, pause or change the song playing on the PC. For volume prefer set_volume.',
    parameters: obj({ action: { type: 'string', enum: Object.keys(VK) }, steps: { type: 'integer', description: '1 to 50. Use 1 except for volume.' } }, ['action']) },
  { name: 'current_time', description: 'Get the current local date and time on the PC.', parameters: obj({}) },
];

const memoryDefinitions = [
  { name: 'remember', description: 'Save one lasting fact the user told you about themselves (tastes, habits), as a short sentence. For their name use set_user_name. Never passwords, codes, or card and document numbers.', parameters: obj({ fact: { type: 'string' } }) },
  { name: 'forget', description: 'Delete a saved fact when the user asks you to forget it.', parameters: obj({ fact: { type: 'string', description: 'The saved fact, as written in your memory' } }) },
];

// Pergunta feita quando a pessoa escolheu "perguntar primeiro" nas Permissões.
const ASK = {
  open_app: ['abrir {0}', 'open {0}'], open_website: ['abrir {0}', 'open {0}'], show_search_results: ['mostrar resultados de {0}', 'show results for {0}'], play_youtube: ['abrir no YouTube {0}', 'open {0} on YouTube'],
  close_app: ['fechar {0}', 'close {0}'], minimize_app: ['minimizar {0}', 'minimize {0}'], click: ['clicar em {0}', 'click {0}'], type_text: ['escrever {0}', 'type {0}'], press_key: ['carregar em {0}', 'press {0}'],
  find_files: ['procurar nos teus ficheiros', 'search your files'], open_file: ['abrir o ficheiro {0}', 'open the file {0}'], summarize_file: ['ler e resumir o ficheiro {0}', 'read and summarize the file {0}'], move_file: ['mover o ficheiro {0}', 'move the file {0}'], trash_file: ['mandar para a Reciclagem o ficheiro {0}', 'send to the Recycle Bin the file {0}'],
  scroll: ['rolar a página', 'scroll the page'], move_mouse: ['mexer o cursor', 'move the pointer'], show_numbers: ['pôr números no ecrã', 'show numbers on screen'], media_control: ['mudar o som ou a música', 'change the sound or music'],
  set_volume: ['mudar o volume', 'change the volume'], brightness: ['mudar o brilho', 'change the brightness'], take_screenshot: ['tirar uma captura do ecrã', 'take a screenshot'], lock_pc: ['bloquear o PC', 'lock the PC'], reminder: ['mexer nos teus lembretes: {0}', 'change your reminders: {0}'],
  remember: ['guardar na memória: {0}', 'save to memory: {0}'], set_user_name: ['guardar o teu nome, {0}', 'save your name, {0}'],
};
const YES = /(^|[^\p{L}])(sim|yes|yeah|yep|claro|confirmo|confirm|pode ser|podes|força|force|ok|okay|isso|certo|exato|correct|sure|go ahead|muda|fecha|do it)(?![\p{L}])/iu;
const NO = /(^|[^\p{L}])(não|nao|no|don't|dont|cancela|cancel|espera|wait)(?![\p{L}])/iu;
// Nunca fechar à força: sem isto o Windows fica sem ambiente de trabalho ou reinicia.
const PROTECTED = new Set(['explorer', 'applicationframehost', 'dwm', 'csrss', 'winlogon', 'wininit', 'services', 'lsass', 'smss', 'svchost', 'sihost', 'shellexperiencehost', 'startmenuexperiencehost', 'searchhost', 'textinputhost', 'system']);

// As janelas de uma app. O título só conta em apps da Loja, senão "Spotify" apanhava um separador do Chrome.
function matchWindows(windows, app, query) {
  const list = windows.filter((w) => w.pid !== process.pid && w.process.toLowerCase() !== 'openskydive');
  const id = app?.id.toLowerCase();
  const byId = id ? list.filter((w) => w.aumid.toLowerCase() === id || (/\.exe$/.test(id) && w.path && id.endsWith(`\\${w.path.toLowerCase().split('\\').pop()}`))) : [];
  if (byId.length) return byId;
  const names = new Set([query, app?.name].filter(Boolean).flatMap((n) => [norm(n), ...(ALIASES.find((a) => a.includes(norm(n))) || [])]));
  return list.filter((w) => names.has(norm(w.process)) || (w.process.toLowerCase() === 'applicationframehost' && names.has(norm(w.title))));
}

function createTools({ controlDeps, helper, openExternal, onAction, setWake, memory, elevate, announce = () => {}, nameChanged = () => {}, permissions = () => ({}), makePlugins = null, shot = null, gaming = null, fileDeps = null, translator = null, language = () => 'pt', later, failed, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) }) {
  let apps = null, turn = 0, said = '', declined = -1;
  const pending = {}, grants = new Map(); // grants: um sim às Permissões vale até a ação ficar feita
  // Só conta como confirmado se o "sim" vier numa fala seguinte à pergunta.
  const confirmed = (kind, key) => {
    const p = pending[kind];
    const ok = p?.key === key && turn > p.turn && turn - p.turn <= 2 && YES.test(said) && !NO.test(said);
    if (ok) delete pending[kind]; else if (!p || p.key !== key || turn > p.turn) pending[kind] = { key, turn };
    return ok;
  };
  // Só com a palavra dita pela pessoa, e quem aprova é ela, na janela do Windows.
  async function openAsAdmin(app, label) {
    if (!/\badmin/i.test(said)) return { error: true, code: 'noadmin', text: 'Refused: the user did not ask for administrator in their latest message.' };
    if (declined === turn) return { error: true, code: 'declined', text: 'The user already declined. Do not try again.' };
    announce(label);
    const r = await elevate(app.id);
    if (r === 'opened') return { text: `Opened ${label} as administrator`, label, action: 'open_admin' };
    if (r === 'declined') { declined = turn; return { error: true, code: 'declined', phrase: label, text: `Cancelled: the user said no in the Windows prompt. Tell them ${label} was not opened, and do not try again.` }; }
    return { error: true, code: 'cantadmin', phrase: label, text: `${label} cannot be opened as administrator (Microsoft Store apps do not allow it). Tell the user.` };
  }
  async function lookup(name) {
    apps ||= await helper.call('apps');
    let app = findApp(apps, name);
    if (!app) { apps = await helper.call('apps'); app = findApp(apps, name); }
    return { app, windows: async () => matchWindows(await helper.call('windows'), app, name) };
  }
  const ownSite = async (u) => { try { return !!await control?.openSite(u); } catch (e) { if (e.message === 'stopped') throw e; return false; } };
  const act = (w, action) => helper.call('window', { hwnd: w.hwnd, pid: w.pid, action });
  const notOpen = (name) => ({ error: true, code: 'notopen', text: `${name} has no open window` });
  const control = controlDeps ? createControl({ ...controlDeps, confirmed, said: () => said, saidYes: () => YES.test(said) && !NO.test(said), waiting: () => !!(pending.control || pending.real || grants.size),
    findWindow: async (name) => {
      const { windows } = await lookup(name);
      let list = await windows();
      // Também pelo título: "no relatório" é a janela que tem esse documento aberto.
      if (!list.length && norm(name).length > 2) list = (await helper.call('windows')).filter((w) => w.pid !== process.pid && w.process.toLowerCase() !== 'openskydive' && ` ${norm(w.title)} `.includes(` ${norm(name)} `));
      return list.find((w) => !w.minimized)?.hwnd || 0;
    } }) : null;
  const plugins = makePlugins?.({ confirmed, control: () => control, helper }) || null;
  const site = (s) => !plugins || !['spotify', 'youtube'].includes(s) || plugins.on(s);
  // Os processos de um programa, para lhe mudar só a ele o som.
  async function processesOf(name) {
    const { app, windows } = await lookup(name), open = await windows(), label = app?.name || open[0]?.title || name;
    const own = open.map((w) => w.process).filter((p) => !PROTECTED.has(p.toLowerCase())), exe = /([^\\]+)\.exe$/i.exec(app?.id || '')?.[1], plain = norm(app?.name || name).replace(/ /g, '');
    return { label, names: [...new Set([...own, exe, /^[a-z0-9]{3,}$/.test(plain) ? plain : null].filter(Boolean))] };
  }
  const pc = createPcControl({ helper, confirmed, processesOf, shot, ...(later ? { later } : {}), ...(failed ? { failed } : {}) });
  const files = fileDeps ? createFiles({ ...fileDeps, confirmed }) : null;
  const impl = {
    ...pc.impl, ...files?.impl, ...createPcStatus({ helper }),
    ...control?.impl,
    async translator_mode({ on }) { return translator.set(on === true); },
    async gaming_mode({ on }) { return gaming.set(on === true); },
    async open_app({ name, how = 'front' }) {
      control?.usedApp();
      const { app, windows } = await lookup(String(name));
      if (how === 'admin' && app) return openAsAdmin(app, app.name);
      const open = how === 'new_window' || how === 'admin' ? [] : await windows();
      const label = app?.name || open[0]?.title || String(name);
      if (open.length && how === 'minimized') {
        for (const w of open) await act(w, 'minimize');
        return { text: `${label} was already open; minimized it`, label, action: 'minimize_app' };
      }
      if (open.length) { await act(open[0], 'show'); return { text: `${label} was already open; brought it to the front`, label }; }
      const like = !app && files ? await files.suggest(String(name)).catch(() => null) : null; if (like) return like;
      if (!app) return { error: true, code: 'notfound', text: `Not found. Installed apps: ${apps.map((a) => a.name).join('; ')}` };
      if (how !== 'minimized') {
        spawn('explorer.exe', [`shell:AppsFolder\\${app.id}`], { detached: true, stdio: 'ignore' }).unref();
        return { text: `Opened ${label}`, label };
      }
      if (!await helper.call('open-minimized', { app: app.id })) throw new Error(`Windows could not open ${label}`);
      // Muitas apps ignoram o pedido: minimiza as janelas que aparecerem.
      let quiet = 0;
      for (let i = 0; i < 60 && quiet < 8; i++) {
        await sleep(200);
        const now = await windows();
        for (const w of now) if (!w.minimized) { await act(w, 'minimize'); quiet = 0; }
        if (now.length && now.every((w) => w.minimized)) quiet++;
      }
      return quiet ? { text: `Opened ${label} minimized`, label } : { text: `Started ${label}, but its window has not appeared yet`, label };
    },
    async close_app({ name }) {
      const { app, windows } = await lookup(String(name));
      let open = await windows();
      const label = app?.name || open[0]?.title || String(name);
      if (!open.length) return notOpen(label);
      const hung = open.filter((w) => w.hung);
      if (hung.length) {
        if (hung.some((w) => PROTECTED.has(w.process.toLowerCase()))) return { error: true, code: 'protected', text: `${label} is not responding, and it is part of Windows, so it cannot be forced to close` };
        if (!confirmed('kill', String(hung[0].pid))) return { error: true, code: 'hung', text: `${label} is not responding. Ask the user whether to force it closed; unsaved work would be lost. If they say yes, call close_app again.` };
        for (const pid of new Set(hung.map((w) => w.pid))) await helper.call('kill', { pid });
        return { text: `Forced ${label} to close`, label };
      }
      for (const w of open) await act(w, 'close');
      for (let i = 0; i < 12; i++) { await sleep(250); open = await windows(); if (!open.length) return { text: `Closed ${label}`, label }; }
      await act(open[0], 'show');
      return { error: true, code: 'stillopen', text: `Asked ${label} to close, but it is still open. It is probably asking the user about unsaved work; tell them to answer on screen.` };
    },
    async minimize_app({ name }) {
      const { app, windows } = await lookup(String(name));
      const open = await windows();
      const label = app?.name || open[0]?.title || String(name);
      if (!open.length) return notOpen(label);
      for (const w of open) await act(w, 'minimize');
      return { text: `Minimized ${label}`, label };
    },
    async set_wake_phrase({ phrase }) {
      const wake = matchPhrase(phrase);
      if (!wake) return { error: true, code: 'badphrase', text: 'Too short. The phrase needs at least 5 letters, like "hey batata".' };
      if (wake.word === 'custom' && !confirmed('wake', norm(wake.phrase))) return { error: true, code: 'confirmwake', phrase: wake.phrase, text: `Not changed yet. Say that you understood "${wake.phrase}" and ask if that is right. If they say yes, call this again with the same phrase.` };
      setWake(wake);
      return { text: `The wake phrase is now "${wake.phrase}"`, label: wake.phrase };
    },
    async set_user_name({ name }) {
      const saved = name ? memory.setName(name, /trata-me por|call me/i.test(said) && said.includes(name)) : null;
      if (!saved) return { error: true, code: 'badname', text: 'That does not look like a name. Ask the user to repeat it.' };
      nameChanged();
      return { text: `Saved. From now on call the user ${saved}.`, label: saved };
    },
    async forget_user_name() {
      memory.setName(''); nameChanged();
      return { text: 'Forgotten. Do not use the name again.', label: ' ' };
    },
    async get_user_name() { return memory.name ? { text: memory.name, phrase: memory.name } : { error: true, code: 'noname', text: 'Unknown' }; },
    async remember({ fact }) {
      const saved = memory.add(fact);
      return saved ? { text: `Saved: ${saved}`, label: saved } : { error: true, code: 'nomemory', text: 'Not saved: empty, too long, or it looks like a password or a card or document number.' };
    },
    async forget({ fact }) {
      const gone = memory.forget(fact);
      return gone ? { text: `Forgotten: ${gone}`, label: gone } : { error: true, code: 'nofact', text: 'No such fact in memory' };
    },
    async open_website({ url, browser }) {
      const u = webUrl(url);
      // "no Chrome" é o Chrome do OpenSkydive; "no meu Chrome" é o da pessoa.
      const ours = !browser || browser === 'openskydive' || (browser === 'chrome' && !/\b(meu|minha|my)\b/i.test(said));
      if (ours && await ownSite(u)) return { text: `Opened ${u} in your own Chrome window, behind what the user is doing.`, label: new URL(u).host };
      if (BROWSERS.includes(browser)) await helper.call('browse', { browser, url: u });
      else await openExternal(u);
      return { text: `Opened ${u}`, label: new URL(u).host };
    },
    async show_search_results({ query, site: where }) {
      const q = encodeURIComponent(String(query));
      if (!site(where)) return { error: true, code: 'pluginoff', phrase: where, text: `The ${where} plugin is turned off. Tell the user they can turn it on in Plugins.` };
      if (where === 'spotify') {
        apps ||= await helper.call('apps');
        await openExternal(findApp(apps, 'spotify') ? `spotify:search:${q}` : `https://open.spotify.com/search/${q}`);
        return { text: 'Showed it in Spotify. It is not playing yet.', label: String(query) };
      }
      const base = { youtube: 'https://www.youtube.com/results?search_query=', maps: 'https://www.google.com/maps/search/' }[where] || 'https://www.google.com/search?q=';
      if (!await ownSite(base + q)) await openExternal(base + q);
      return { text: 'Opened the results page', label: String(query) };
    },
    async media_control({ action, steps = 1 }) {
      if (!Object.hasOwn(VK, action)) throw new Error('Unknown action');
      const times = action.startsWith('volume') ? Math.max(1, Math.min(50, Math.trunc(Number(steps)) || 1)) : 1;
      await helper.call('key', { vk: VK[action], times });
      return { text: 'Done', label: action };
    },
    async current_time() { return { text: new Date().toString() }; },
  };
  const grantKey = (name, i) => `${name}:${norm(String(i.id ?? i.name ?? i.url ?? i.query ?? i.target ?? i.number ?? i.text ?? i.key ?? i.action ?? i.fact ?? i.direction ?? [i.app, i.level, i.change, i.mute].filter((v) => v !== undefined).join(' ')))}`;
  function policy(name, input) {
    const group = groupOf(name), level = group && permissions()[group];
    if (!level || level === 'auto' || (level === 'ask' && name === 'power')) return null; // desligar já pergunta sempre
    if (level === 'never') return { error: true, code: 'forbidden', text: 'The user turned this off in Settings > Permissions. Do not do it another way; tell them where to change it.' };
    const k = grantKey(name, input), g = grants.get(k);
    if (g !== undefined && turn - g <= 2 && !NO.test(said)) return null;
    grants.delete(k);
    if (confirmed(`allow:${k}`, k)) { grants.set(k, turn); return null; }
    const what = k.slice(name.length + 1) && String(input.name ?? input.url ?? input.query ?? input.target ?? input.number ?? input.text ?? input.key ?? input.fact ?? '').slice(0, 120);
    const [pt, en] = (ASK[name] || ['fazer isto', 'do this']).map((s) => s.replace('{0}', () => what || (s.startsWith('clicar') ? 'onde está o cursor' : s.startsWith('click') ? 'where the pointer is' : '')));
    return { error: true, code: 'confirmdo', say: { pt: `Posso ${pt}?`, en: `May I ${en}?` }, text: `Not done yet: the user wants to be asked first. Ask: "May I ${en}?" If they say yes, call the same tool again with the same values.` };
  }
  let running = 0;
  async function runTool(name, input, ctx = {}) {
    running++;
    try {
      input ||= {};
      const plugin = plugins?.handles(name);
      if (gaming?.on && HANDS.has(name)) return { error: true, code: 'gaming', text: 'Refused: gaming mode is on, so keys, mouse and anything over the game are off. Tell the user in a few words.', say: { pt: 'Durante o jogo não uso teclas nem o rato.', en: "I don't use keys or the mouse while you play." } };
      if (!plugin && !Object.hasOwn(impl, name)) throw new Error(`Unknown tool ${name}`);
      const stop = policy(name, input);
      if (stop) return stop;
      let r = await (plugin ? plugins.run(name, input) : impl[name](input, { lang: language(), ...ctx }));
      if (/^(?:show_search_results|play_youtube|open_website|show_numbers)$/.test(name)) files?.stale(); // "abre o segundo" passa a ser outra coisa
      if (r?.again && grants.has(grantKey(name, input))) grants.set(grantKey(name, r.again.input), turn);
      if (name === 'play_youtube' && !r) { // sem Chrome: os resultados, no browser da pessoa
        await openExternal(`https://www.youtube.com/results?search_query=${encodeURIComponent(input.query)}`);
        r = { text: 'Opened the YouTube results page in their browser; they choose the video.', label: String(input.query), action: 'show_search_results' };
      }
      // Se a própria ação ainda pergunta alguma coisa, o sim às Permissões continua a valer para a resposta.
      if (!(r.error && /^(confirm|hung)/.test(r.code || ''))) grants.delete(grantKey(name, input)); else if (grants.has(grantKey(name, input))) grants.set(grantKey(name, input), turn);
      if (r.label) onAction({ name: r.action || name, label: r.label });
      return r;
    } catch (e) { return { error: true, text: e.message, ...(e.code === 'network' ? { code: 'network' } : {}) }; } finally { running--; }
  }
  return {
    get working() { return running > 0; },
    // Muda com os plugins ligados e com as Permissões: a IA só vê o que pode usar.
    get definitions() {
      const off = permissions();
      const base = [...definitions, ...statusDefinitions, ...(gaming ? gamingDefinitions : []), ...(translator ? translatorDefinitions : []), ...(files ? fileDefinitions : []), ...pcDefinitions.filter((d) => shot || d.name !== 'take_screenshot'), ...(control ? controlDefinitions : [])].map((d) => {
        if (d.name !== 'show_search_results' || (site('spotify') && site('youtube'))) return d;
        return { ...d, parameters: { ...d.parameters, properties: { ...d.parameters.properties, site: { type: 'string', enum: d.parameters.properties.site.enum.filter(site) } } } };
      });
      return [...base, ...(plugins?.definitions || [])].filter((d) => off[groupOf(d.name)] !== 'never');
    },
    control, plugins, files,
    endTurn: () => control?.end(), cancel: (all) => { if (all && pc.stop()) onAction({ name: 'power_cancel', label: ' ' }); return control?.stop(all); },
    memoryDefinitions, runTool, beginTurn(text) { turn++; said = String(text); if (NO.test(said)) { control?.revoke(); grants.clear(); } for (const [k, t] of grants) if (turn - t > 2) grants.delete(k); }, pending,
  };
}
module.exports = { createTools, definitions, matchWindows, findApp, webUrl };
