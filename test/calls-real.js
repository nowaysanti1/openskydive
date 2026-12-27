'use strict';
// Sessões de som verdadeiras do Windows, com programas feitos aqui e quase inaudíveis. Não usa o microfone. Uso: node test/calls-real.js <pasta>
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict');
const { execFileSync, spawn } = require('node:child_process');
const { WinHelper } = require('../src/winhelper'), { CallWatch, DEFAULT_CALL_APPS } = require('../src/calls'), { encodeWav } = require('../src/text');
const dir = path.resolve(process.argv[2]); fs.mkdirSync(dir, { recursive: true });
const wav = path.join(dir, 'toque.wav'), exe = (n) => path.join(dir, `${n}.exe`);
fs.writeFileSync(wav, encodeWav(Float32Array.from({ length: 16000 * 5 }, (_, i) => 0.012 * Math.sin(i * 0.17))));
if (!fs.existsSync(exe('discord'))) execFileSync('powershell.exe', ['-NoProfile', '-Command', `Add-Type -OutputType WindowsApplication -OutputAssembly '${exe('discord')}' -TypeDefinition 'public class P { public static void Main(string[] a) { new System.Media.SoundPlayer(a[0]).PlaySync(); } }'`]);
fs.copyFileSync(exe('discord'), exe('spotify'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
(async () => {
  const seen = [], log = [];
  const w = new CallWatch({ settings: () => ({ on: true, apps: DEFAULT_CALL_APPS, extra: [] }), changed: (v) => log.push(v && `${v.kind} ${v.id}`) });
  const h = new WinHelper('winhelper.ps1', (m) => { if (m.event === 'audio') { seen.push(m.error || m.list); w.feed(m.list); } });
  await h.call('calls', { on: true, self: process.pid });
  const clock = setInterval(() => w.tick(), 500); await sleep(2500);
  const play = (n) => new Promise((r) => spawn(exe(n), [wav], { stdio: 'ignore' }).on('exit', r));
  await play('spotify'); assert.ok(seen.some((s) => /s spotify/.test(s)), `não viu o som: ${JSON.stringify(seen)}`); assert.deepEqual(log, []); console.log('ok: música não silencia');
  await play('discord'); assert.deepEqual(log, ['ring discord']); console.log('ok: toque detetado, mesmo aberto por nós');
  await sleep(8000); assert.deepEqual(log, ['ring discord', null]); console.log('ok: acaba sozinho');
  clearInterval(clock); h.stop();
})().catch((e) => { console.error('FALHOU', e.message); process.exit(1); });
