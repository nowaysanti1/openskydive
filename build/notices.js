'use strict';
// Junta num só ficheiro as licenças de tudo o que vai no instalador. Uso: npm run notices
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..'), text = (f) => fs.readFileSync(path.join(__dirname, 'licenses', `${f}.txt`), 'utf8').trim();
const lock = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')).packages;
const onnx = text('onnxruntime');
const MISSING = { 'onnxruntime-common': onnx, 'onnxruntime-node': onnx, 'onnxruntime-web': onnx, standardwebhooks: text('standardwebhooks') };
const ISC = (who) => `ISC License\n\nCopyright (c) ${who}\n\nPermission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.\n\nTHE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;
const out = ['OpenSkydive: third-party software notices', '',
  'OpenSkydive includes the software below, under its own licenses. Electron and Chromium notices are in LICENSE.electron.txt and LICENSES.chromium.html.',
  'libvips and other LGPL libraries (listed under @img/sharp-win32-x64) are separate DLLs in resources/app.asar.unpacked/node_modules/@img/sharp-win32-x64/lib and can be replaced. Their source code: https://github.com/lovell/sharp-libvips and https://github.com/libvips/libvips',
  'Speech models (Whisper) and local AI models are not included: they are downloaded only if the user agrees, under the licenses of their publishers.'];
const add = (name, body) => out.push('', '='.repeat(78), name, '='.repeat(78), '', body.replace(/\r/g, '').trim());
add('Silero VAD (assets/silero_vad_v5.onnx) - MIT', text('silero-vad'));
add('WeSpeaker voxceleb_resnet34_LM (assets/voice_resnet34.onnx) - CC-BY-4.0', 'Speaker embedding model "voxceleb_resnet34_LM.onnx" by the WeSpeaker project (https://github.com/wenet-e2e/wespeaker), trained on VoxCeleb2.\nSource: https://huggingface.co/Wespeaker/wespeaker-voxceleb-resnet34-LM\nLicensed under the Creative Commons Attribution 4.0 International License: https://creativecommons.org/licenses/by/4.0/legalcode\nChanges: none, only the file name. Provided as is, without warranties. The authors do not endorse OpenSkydive.');
for (const [k, v] of Object.entries(lock)) {
  const dir = path.join(root, k);
  if (!k || v.dev || !fs.existsSync(dir)) continue;
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')), name = pkg.name;
  const files = fs.readdirSync(dir).filter((f) => /^(licen[sc]e|notice|copying|thirdparty)/i.test(f));
  let body = files.map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n\n');
  if (!body) body = MISSING[name] || (name === 'guid-typescript' ? ISC(pkg.author?.name || pkg.author) : '');
  if (!body) throw new Error(`Falta o texto da licença de ${name}`);
  if (name.startsWith('@img/sharp-')) body += `\n\n${fs.readFileSync(path.join(dir, 'README.md'), 'utf8')}`;
  add(`${name} ${pkg.version} - ${v.license || pkg.license}`, body);
}
add('ONNX Runtime third-party notices', text('onnxruntime-terceiros'));
add('GNU Lesser General Public License v3', text('LGPL-3.0'));
add('GNU General Public License v3', text('GPL-3.0'));
fs.writeFileSync(path.join(root, 'THIRD_PARTY_NOTICES.txt'), out.join('\n').replace(/\n/g, '\r\n') + '\r\n');
console.log(`${out.filter((l) => l.startsWith('=====')).length / 2} avisos juntos`);
