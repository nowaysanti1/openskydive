'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT } = require('./appearance');
const { DEFAULT_PERMISSIONS } = require('./permissions');
const { DEFAULT_PLUGINS } = require('./plugins');
const { DEFAULT_CALL_APPS } = require('./calls');
const { writeAtomic, readSafe } = require('./atomic'), { list } = require('./saves');

const DEFAULTS = { language: 'auto', provider: null, voice: 'auto', hearing: 'auto', localSize: 'accurate', fallback: false, // fallback: se a IA escolhida falhar, usar a deste PC
  wakeMode: 'wake', wakeWord: 'openskydive', wakeCustom: '', wakeLevel: 'normal', overlay: true, screenImage: false, pointer: 'own', // o rato que usa: 'own' é o cursor dele, 'user' é o da pessoa
  appearance: {},
  season: 'auto', seasonSnow: true, seasonSounds: true, seasonOff: '', seasonGreeted: '', godTheme: 'auto', // seasonOff: festa em que se escolheu o aspeto normal; godTheme só vale para administradores
  voiceNames: { pt: '', en: '' }, cloudVoices: {}, speed: 1, volume: 100, micId: '', micLevel: 'normal', noise: 'normal', micVoice: {}, knownOnly: false, gameAuto: false, gameListen: 'shortcut', fileFolders: [], shortcut: 'Control+Shift+Space', saveChats: true, sidebar: true,
  updates: true, updateChecked: 0, // procurar versões novas uma vez por dia
  callQuiet: true, callApps: DEFAULT_CALL_APPS, callExtra: [], pauseUntil: 0, // pauseUntil: hora em que a pausa acaba; -1 = até a pessoa retomar
  permissions: DEFAULT_PERMISSIONS, plugins: DEFAULT_PLUGINS, mcp: [], // mcp: plugins da própria pessoa; os valores secretos ficam cifrados
  keys: {}, models: {}, modelLists: {}, ready: {},
  // A OpenSkydive AI usa a chave do Groq (engine groq) ou um modelo do Ollama (engine local). tested: modelo -> valores medidos neste PC.
  skydive: { engine: 'groq', model: 'qwen3.5:2b', tested: {} } };

// As chaves são cifradas com a conta do Windows (DPAPI) antes de irem para o disco.
class Config {
  constructor(dir, safeStorage) {
    this.dir = dir; this.safe = safeStorage; this.sealed = !!safeStorage.sealed; // numa conta, as próprias definições também ficam no cofre
    this.file = path.join(dir, this.sealed ? 'config.dat' : 'config.json');
    const got = readSafe(this.file, (b) => { const j = JSON.parse(this.sealed ? this.safe.decryptString(b) : b.toString('utf8')); if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('bad'); return j; });
    const saved = got?.value || {}; this.trouble = !got ? '' : got.broken ? 'lost' : got.restored ? 'restored' : ''; // estava estragado: voltou à última cópia boa, ou aos valores de origem
    this.data = { ...structuredClone(DEFAULTS), ...saved };
    if (saved.fallback === undefined) this.data.fallback = saved.skydive?.offline === true; // até à 1.9 a opção só existia na OpenSkydive AI
    for (const k of ['permissions', 'plugins', 'voiceNames', 'callApps']) this.data[k] = { ...DEFAULTS[k], ...saved[k] }; // o que é novo entra com o valor de origem
  }
  save() {
    const s = JSON.stringify(this.data, null, 2);
    writeAtomic(this.file, this.sealed ? this.safe.encryptString(s) : s, { keep: true });
  }
  update(patch) { Object.assign(this.data, patch); this.save(); }
  isReady(p) {
    if (p !== 'openskydive') return !!this.data.ready[p];
    const { engine, model, tested } = this.data.skydive;
    return engine === 'local' ? !!tested[model] : !!this.data.ready.groq;
  }
  key(provider) {
    if (provider === 'openskydive') provider = 'groq';
    const v = this.data.keys[provider];
    if (!v) return '';
    try { return this.safe.decryptString(Buffer.from(v, 'base64')); } catch { return ''; }
  }
  accept(chosen, key, { models, model }) {
    const provider = chosen === 'openskydive' ? 'groq' : chosen;
    if (key) {
      if (!this.safe.isEncryptionAvailable()) throw new Error('O Windows não permitiu cifrar a chave');
      this.data.keys[provider] = this.safe.encryptString(key).toString('base64');
    } else delete this.data.keys[provider];
    this.data.modelLists[provider] = models;
    if (!models.includes(this.data.models[provider])) this.data.models[provider] = model;
    this.data.ready[provider] = true;
    this.data.provider = chosen;
    this.save();
  }
  // Uma chave que a pessoa tira também sai das cópias, e o resto delas fica.
  scrub(provider) {
    for (const f of [`${this.file}.bak`, `${this.file}.broken`, ...list(this.dir).map((b) => path.join(this.dir, 'backups', b, path.basename(this.file)))]) {
      if (!fs.existsSync(f)) continue;
      try { const raw = fs.readFileSync(f), c = JSON.parse(this.sealed ? this.safe.decryptString(raw) : raw.toString('utf8')); if (!c.keys?.[provider]) continue; delete c.keys[provider]; delete c.ready?.[provider]; const s = JSON.stringify(c, null, 2); writeAtomic(f, this.sealed ? this.safe.encryptString(s) : s); } catch { fs.rmSync(f, { force: true }); }
    }
  }
  forget(chosen) {
    const provider = chosen === 'openskydive' ? 'groq' : chosen;
    for (const k of ['keys', 'models', 'modelLists', 'ready']) delete this.data[k][provider];
    if (this.data.provider && !this.isReady(this.data.provider)) this.data.provider = null;
    this.save(); this.scrub(provider);
  }
  // O que a interface pode ver: nunca as chaves.
  view() {
    const { keys, mcp, ...rest } = this.data;
    const hasKey = Object.fromEntries(Object.keys(keys).map((k) => [k, true]));
    return { ...rest, ready: { ...rest.ready, openskydive: this.isReady('openskydive') }, modelLists: { ...rest.modelLists, openskydive: rest.modelLists.groq || [] }, models: { ...rest.models, openskydive: rest.models.groq }, appearance: { ...DEFAULT, ...rest.appearance }, hasKey: { ...hasKey, openskydive: hasKey.groq } };
  }
}
module.exports = { Config };
