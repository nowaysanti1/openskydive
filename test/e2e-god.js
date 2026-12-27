'use strict';
// Modo deus na app real, com um GitHub simulado: nada vai à internet, nem abre o browser, nem mexe na área de transferência. Uso: electron test/e2e-god.js <pasta> <dono|outro>
const { app, BrowserWindow, safeStorage, shell, clipboard } = require('electron');
const fs = require('node:fs'), path = require('node:path');
const data = path.resolve(process.argv[2]), part = process.argv[3];
process.env.OPENSKYDIVE_DATA = data; process.env.OPENSKYDIVE_CHROME = 'off';
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
fs.mkdirSync(data, { recursive: true });
Object.defineProperty(app, 'isPackaged', { value: true }); app.setLoginItemSettings = () => {}; app.getLoginItemSettings = () => ({ openAtLogin: false, launchItems: [] });
const opened = [], copied = []; shell.openExternal = async (u) => { opened.push(u); }; clipboard.writeText = (s) => { copied.push(s); };
const RealDate = Date; let shift = 0;
globalThis.Date = class extends RealDate { constructor(...a) { if (a.length) super(...a); else super(RealDate.now() + shift); } static now() { return RealDate.now() + shift; } };
const { WinHelper } = require('../src/winhelper'); const realCall = WinHelper.prototype.call;
WinHelper.prototype.call = function (op, a) { if (op === 'calls') { this.start(); return Promise.resolve(true); } return realCall.call(this, op, a); };
const { OWNER } = require('../src/admin');
const me = part === 'dono' ? { id: OWNER, login: 'dona-teste' } : { id: 501, login: 'rita-teste' };
let approved = false, online = true, asked = 0, list = { owner: { id: OWNER, name: 'Dona' }, admins: [{ id: 502, name: 'Rui' }] };
globalThis.fetch = async (url) => {
  const json = (o, status = 200) => new Response(JSON.stringify(o), { status }); url = String(url); asked++;
  if (!online) throw new TypeError('fetch failed');
  if (url.endsWith('/device/code')) return json({ device_code: 'dc-segredo', user_code: 'ABCD-1234', interval: 5, expires_in: 900 });
  if (url.endsWith('/access_token')) return json(approved ? { access_token: 'gho_segredo' } : { error: 'authorization_pending' });
  if (url === 'https://api.github.com/user') return json(me);
  if (url.includes('/contents/admins.json')) return json(list);
  if (url.endsWith('/users/ze-teste')) return json({ id: 777, login: 'ze-teste', type: 'User', created_at: '2020-01-01' });
  return json({}, 404);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const wait = async (what, fn, ms = 9000) => { const end = RealDate.now() + ms; while (RealDate.now() < end) { if (await fn()) { console.log('ok:', what); return; } await sleep(80); } throw new Error(`Demorou demais: ${what}`); };
const check = (ok, what) => { if (!ok) throw new Error(what); console.log('ok:', what); };
app.whenReady().then(async () => {
  shift = new RealDate(2027, 6, 10, 15).getTime() - RealDate.now(); // julho: nenhuma festa
  const mine = { main: '#33aa77', wave: '#aa66ff', background: '#20104a', size: 'normal', dim: 80, image: false };
  fs.writeFileSync(path.join(data, 'config.json'), JSON.stringify({ language: 'pt', provider: 'groq', ready: { groq: true }, models: { groq: 'openai/gpt-oss-120b' }, voice: 'windows', wakeMode: 'always', appearance: mine, godTheme: 'halloween', keys: { groq: safeStorage.encryptString('gsk_teste').toString('base64') } }));
  const saved = () => JSON.parse(fs.readFileSync(path.join(data, 'config.json'), 'utf8'));
  await wait('janelas', () => BrowserWindow.getAllWindows().length > 1, 20000);
  const find = (f) => BrowserWindow.getAllWindows().find((x) => x.webContents.getURL().includes(f));
  await wait('indicador', () => find('overlay.html') && find('index.html'));
  const w = find('index.html'), errors = []; w.webContents.setAudioMuted(true); w.webContents.on('console-message', (e) => { if (e.level === 'error') errors.push(e.message); });
  const js = (c) => w.webContents.executeJavaScript(c), shot = async (n) => { await sleep(400); fs.writeFileSync(path.join(data, `${n}.png`), (await w.webContents.capturePage()).toPNG()); };
  const logo = () => js(`document.querySelector('.side-top img').getAttribute('src')`), text = (id) => js(`document.getElementById('${id}').textContent`), shown = (id) => js(`document.getElementById('${id}').getClientRects().length>0`), click = (id) => js(`document.getElementById('${id}').click()`);
  const pick = (v) => js(`(()=>{const e=document.getElementById('god-theme');e.value='${v}';e.dispatchEvent(new Event('change',{bubbles:true}))})()`);
  await wait('conversa', () => js(`!document.getElementById('talk').hidden && document.getElementById('status').textContent!==t('s_loading')`), 60000);
  w.setContentSize(1180, 760);
  check(/logo\.svg/.test(await logo()), 'um tema escrito à mão nas definições não vale sem entrar'); check(asked === 0, 'sem entrar, não fala com o GitHub');
  await js(`document.getElementById('open-setup').click();document.getElementById('tab-look').click();document.getElementById('god').scrollIntoView()`);
  check(await shown('god-in') && !await shown('god-theme-row') && !await shown('god-people'), 'de fora só há o botão de entrar'); await shot(`${part}-1-entrar`);
  await js(`sky.god('theme','christmas')`); check(/logo\.svg/.test(await logo()) && saved().godTheme === 'halloween', 'pedir o tema por fora também não dá');
  await click('god-in'); await wait('mostra o código', async () => await text('god-number') === 'ABCD-1234'); await js(`document.getElementById('god').scrollIntoView()`); await shot(`${part}-2-codigo`);
  await click('god-open'); await wait('abre só a página oficial', () => opened.at(-1) === 'https://github.com/login/device' && copied.at(-1) === 'ABCD-1234');
  approved = true;
  if (part === 'outro') {
    await wait('quem não é administrador fica a saber', async () => (await text('god-hint')).includes('não é administradora'), 15000);
    check(!await shown('god-theme-row') && !await shown('god-people') && /logo\.svg/.test(await logo()), 'e não tem o modo deus'); await shot('outro-3');
    list.admins.push({ id: 501, name: 'Rita' }); await click('god-check'); await wait('com o cargo dado, passa a ter', async () => (await text('god-hint')).includes('Olá, Rita') && await shown('god-theme-row')); check(!await shown('god-people'), 'mas não nomeia outros');
    check((await js(`sky.god('prepare',{add:{id:777,name:'x'},agreed:true})`)).code === 'notowner', 'nem por fora');
    await pick('easter'); await wait('Páscoa em julho', async () => /pascoa/.test(await logo()));
    list.admins = []; await click('god-check'); await wait('sem o cargo, volta ao aspeto dele', async () => /logo\.svg/.test(await logo()) && !await shown('god-theme-row'));
  } else {
    await wait('o dono entra', async () => (await text('god-hint')).includes('Olá, Dona') && await shown('god-people'), 15000);
    for (const [id, name] of [['christmas', /natal/], ['easter', /pascoa/], ['halloween', /halloween/]]) { await pick(id); await wait(`${id} em julho`, async () => name.test(await logo())); }
    await js(`document.getElementById('god').scrollIntoView()`); await shot('dono-3-temas');
    await js(`document.getElementById('party').click()`); await wait('o botão da barra ainda troca para o normal', async () => /logo\.svg/.test(await logo())); await js(`document.getElementById('party').click()`); await wait('e volta', async () => /halloween/.test(await logo()));
    shift = new RealDate(2027, 11, 25, 15).getTime() - RealDate.now(); await sleep(900); check(/halloween/.test(await logo()), 'Halloween no dia de Natal, se quiser');
    await pick('normal'); await wait('Normal no dia de Natal', async () => /logo\.svg/.test(await logo())); await pick('auto'); await wait('Automático volta ao calendário', async () => /natal/.test(await logo()));
    // Nomear
    await js(`document.getElementById('god-login').value='ze-teste';document.getElementById('god-find').requestSubmit()`); await wait('mostra a conta encontrada', async () => (await text('god-who')).includes('777'));
    check(await js(`document.getElementById('god-add').disabled`), 'sem a pessoa aceitar, não avança'); await click('god-agreed'); await js(`document.getElementById('god-found').scrollIntoView({block:'center'})`); await shot('dono-4-nomear');
    await click('god-add'); await wait('prepara a lista e abre o GitHub', () => opened.at(-1).endsWith('/edit/main/admins.json')); check(JSON.parse(copied.at(-1)).admins.length === 2, 'sem apagar quem já lá estava');
    await wait('explica o que fazer', async () => (await text('god-result')).includes('Commit changes')); list = JSON.parse(copied.at(-1)); await click('god-check'); await wait('aparece na lista', async () => (await text('god-list')).includes('ze-teste'));
    // Sete dias sem internet
    await pick('easter'); await wait('Páscoa', async () => /pascoa/.test(await logo())); online = false; shift += 5 * 86_400_000; await sleep(1200); check(/pascoa/.test(await logo()), 'cinco dias sem internet: continua');
    shift += 3 * 86_400_000; await wait('oito dias: volta ao calendário e explica', async () => /natal|logo\.svg/.test(await logo()) && (await text('god-hint')).length > 40); check(!await shown('god-theme-row'), 'e esconde a escolha');
    online = true; await click('god-check'); await wait('com internet volta', async () => /pascoa/.test(await logo()));
    await js(`document.querySelector('[name=language][value=en]').click()`); await wait('inglês', async () => (await text('god-hint')).startsWith('Hello, Dona')); await js(`document.getElementById('god').scrollIntoView()`); await sleep(200);
    w.setContentSize(420, 640); await sleep(500); check(await js(`[...document.querySelectorAll('#god *')].every(e=>{const b=e.getBoundingClientRect();return !b.width||b.right<=innerWidth+1})`), 'cabe na janela pequena'); await shot('dono-5-pequena');
  }
  const disk = fs.readdirSync(data).filter((f) => /\.(json|dat)$/.test(f)).map((f) => { const b = fs.readFileSync(path.join(data, f)); let s = b.toString(); try { s += safeStorage.decryptString(b); } catch {} return s; }).join(); check(!/gho_segredo|dc-segredo/.test(disk), 'a autorização do GitHub não fica guardada');
  await click('god-out'); await wait('sair esquece a conta', async () => await shown('god-in') && saved().godTheme === 'auto'); check(JSON.stringify(saved().appearance) === JSON.stringify(mine), 'as cores dele ficaram iguais');
  check(!errors.length, `sem erros ${errors.join('; ')}`); console.log('TUDO OK', part); app.quit();
}).catch((e) => { console.log('FALHOU', part, e.stack); app.exit(1); });
require('./enter'); require('../src/main.js');
