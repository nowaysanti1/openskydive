'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { DEFAULT } = require('./appearance');
const { DEFAULT_PERMISSIONS } = require('./permissions');
const { DEFAULT_PLUGINS } = require('./plugins');

const DEFAULTS = { language: 'auto', provider: null, voice: 'auto', hearing: 'auto', localSize: 'accurate', wakeMode: 'wake', wakeWord: 'openskydive', wakeCustom: '', wakeLevel: 'normal', overlay: true, screenImage: false, appearance: {},
  voiceNames: { pt: '', en: '' }, cloudVoices: {}, speed: 1, volume: 100, micId: '', micLevel: 'normal', shortcut: 'Control+Shift+Space', saveChats: true, sidebar: true,
  permissions: DEFAULT_PERMISSIONS, plugins: DEFAULT_PLUGINS, mcp: [], // mcp: plugins da própria pessoa; os valores secretos ficam cifrados
  keys: {}, models: {}, modelLists: {}, ready: {},
  // A OpenSkydive AI usa a chave do Groq (engine groq) ou um modelo do Ollama (engine local). tested: modelo -> valores medidos neste PC.
  skydive: { engine: 'groq', model: 'qwen3.5:2b', offline: false, tested: {} } };

// As chaves são cifradas com a conta do Windows (DPAPI) antes de irem para o disco.
class Config {
  constructor(dir, safeStorage) {
    this.file = path.join(dir, 'config.json');
    this.safe = safeStorage;
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch {}
    this.data = { ...structuredClone(DEFAULTS), ...saved };
    for (const k of ['permissions', 'plugins', 'voiceNames']) this.data[k] = { ...DEFAULTS[k], ...saved[k] }; // o que é novo entra com o valor de origem
  }
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(`${this.file}.tmp`, JSON.stringify(this.data, null, 2));
    fs.renameSync(`${this.file}.tmp`, this.file);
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
  forget(chosen) {
    const provider = chosen === 'openskydive' ? 'groq' : chosen;
    for (const k of ['keys', 'models', 'modelLists', 'ready']) delete this.data[k][provider];
    if (this.data.provider && !this.isReady(this.data.provider)) this.data.provider = null;
    this.save();
  }
  // O que a interface pode ver: nunca as chaves.
  view() {
    const { keys, mcp, ...rest } = this.data;
    const hasKey = Object.fromEntries(Object.keys(keys).map((k) => [k, true]));
    return { ...rest, ready: { ...rest.ready, openskydive: this.isReady('openskydive') }, modelLists: { ...rest.modelLists, openskydive: rest.modelLists.groq || [] }, models: { ...rest.models, openskydive: rest.models.groq }, appearance: { ...DEFAULT, ...rest.appearance }, hasKey: { ...hasKey, openskydive: hasKey.groq } };
  }
}
module.exports = { Config };
