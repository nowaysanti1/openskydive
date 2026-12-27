'use strict';
// Modo Gaming e o Chrome da app: guarda as abas, fecha, reabre; com texto por enviar não fecha. Chrome fora do ecrã, perfil à parte, páginas só deste PC.
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path'), assert = require('node:assert'), { Browser } = require('../src/browser'), { WinHelper } = require('../src/winhelper'), c = new WinHelper('control.ps1');
(async () => {
  const s = http.createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(`<title>${q.url}</title><input id="a"><input type="checkbox">`); }).listen(0, '127.0.0.1'); await new Promise((r) => s.once('listening', r));
  const at = `http://127.0.0.1:${s.address().port}`, dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sky-pack-')), b = new Browser({ profile: dir, args: ['--window-position=-32000,-32000', '--mute-audio'], hold: (pid) => c.call('hold', { pid, ms: 2500 }) }), closed = async () => { for (let i = 0; i < 60 && b.proc; i++) await new Promise((r) => setTimeout(r, 100)); return !b.proc; };
  try {
    assert.deepEqual(await b.pack(), [], 'fechado: nada a guardar');
    await b.openUrl(`${at}/um`); await b.openUrl(`${at}/dois`);
    await b.send('Runtime.evaluate', { expression: "document.getElementById('a').value='por enviar'" }, await b.session());
    assert.equal(await b.pack(), false); assert.ok(b.open, 'com texto por enviar fica aberto');
    await b.send('Runtime.evaluate', { expression: "document.getElementById('a').value=''" }, await b.session());
    const urls = await b.pack(); assert.deepEqual([...urls].sort(), [`${at}/dois`, `${at}/um`]); assert.ok(await closed(), 'fechou');
    for (const u of urls) await b.openUrl(u); assert.equal(b.tabs.length >= 2, true); console.log('TUDO OK', urls.length, 'abas');
  } catch (e) { console.log('FALHOU', e.message); process.exitCode = 1; } finally { b.close(); await closed(); s.close(); c.stop?.(); setTimeout(() => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch {} process.exit(); }, 1500); }
})();
