'use strict';
// O que a página “Conta” das definições pode pedir. A palavra-passe chega aqui, serve para abrir o cofre e não fica guardada nem vai para registos.
const fs = require('node:fs'), path = require('node:path');
const { own } = require('./profile'), { backup } = require('./saves'), { writeAtomic } = require('./atomic'), { badPassword } = require('./vault');
const { pack, unpack, cleanSettings, cleanImport, merge, LIMIT } = require('./transfer');
const CODES = new Set(['wrong', 'wait', 'short', 'long', 'weak', 'gone', 'name', 'email', 'mailtaken', 'taken', 'encryption', 'linktaken', 'lastlink', 'denied', 'expired', 'google', 'googleport', 'nogoogle', 'canceled', 'net', 'notours', 'newer', 'big', 'bad', 'copy', 'ENOSPC']);
function accountActions({ profile, version, config, memory, chats, plugins, known, cleanPhrase, ask, en, dialog, trash, copy, restart, signin, outside = () => null, imported = () => {}, kdf }) {
  const { accounts, id, key, root } = profile; let picked = null;
  const view = () => { const me = accounts.view().find((a) => a.id === id); return { me: me ? { name: me.name, email: me.email, auto: me.auto, nopass: me.nopass, links: me.links } : null, left: own(root).length > 0, google: !!signin?.google, signing: signin?.view() || null }; };
  const actions = {
    view: async () => ({}),
    copy: async (v) => { if (typeof v === 'string' && /^[A-Z0-9-]{29}$/.test(v)) copy(v); return {}; },
    out: async () => { restart(); return {}; },
    edit: async (v) => { accounts.edit(id, { name: v.name, email: v.email }); return {}; },
    auto: async (v) => { accounts.settle(accounts.get(id), key, v.on === true); return {}; },
    link: async (v) => { const who = await signin.start(v.provider); accounts.link(id, key, who); return {}; },
    'link-open': async () => { signin.openGithub(); return {}; },
    'link-stop': async () => { signin.cancel(); return {}; },
    unlink: async (v) => { accounts.unlink(id, key, v.provider); return {}; },
    // Junta à conta o que ficou na app de antes, sem apagar nada de nenhum dos lados.
    'bring-left': async () => { const d = outside(); if (!d) return { ok: false, code: 'gone' }; backup(profile.dir, `${version}.juntar`); const n = merge(cleanImport(d), { config, memory, chats, plugins, known, cleanPhrase }, { keys: true, voices: true }); return { n, config: imported() }; },
    change: async (v) => ({ code: (await accounts.change(id, v.password, v.next)).code }),
    delete: async (v) => {
      if (!id) return { ok: false, code: 'gone' }; await accounts.verify(id, v.password); const me = view().me;
      if (!await ask(en() ? `Delete the account “${me.name}”?` : `Apagar a conta “${me.name}”?`, en() ? 'Its keys, conversations, memory, notes, reminders and settings can never be opened again, not even with the recovery code. This cannot be undone.' : 'As chaves, conversas, memória, notas, lembretes e definições dela deixam de se poder abrir para sempre, nem com o código de recuperação. Não dá para voltar atrás.', en() ? 'Delete for good' : 'Apagar para sempre')) return { ok: false, code: 'canceled' };
      accounts.forget(id); restart(); return {};
    },
    'clear-left': async () => {
      const files = own(root); if (!id || !files.length) return {};
      if (!await ask(en() ? 'Send the data outside the account to the Recycle Bin?' : 'Mandar para a Reciclagem os dados que estão fora da conta?', en() ? 'First check that your conversations, notes and keys are in the account. Older versions of the app will start empty.' : 'Vê primeiro se as tuas conversas, notas e chaves estão na conta. As versões antigas da app passam a começar do zero.', en() ? 'Send to the Recycle Bin' : 'Mandar para a Reciclagem')) return { ok: false, code: 'canceled' };
      for (const f of files) { await trash(path.join(root, f)); fs.rmSync(path.join(root, `${f}.bak`), { force: true }); } // a cópia anterior de cada ficheiro também não pode ficar aberta
      const copies = path.join(root, 'backups'); if (fs.existsSync(copies)) await trash(copies); return {};
    },
    export: async (v) => {
      const weak = badPassword(v.password); if (weak) return { ok: false, code: weak };
      const day = new Date().toLocaleDateString('sv'), r = await dialog.save(`OpenSkydive-${day}.skydive`); if (r.canceled || !r.filePath) return { ok: false, code: 'canceled' };
      const data = { settings: cleanSettings(config.data), memory: { name: memory.name, say: memory.say, facts: memory.facts }, ...plugins.give(), chats: chats.sorted(), mcp: config.data.mcp.map((m) => m.name) };
      if (v.keys === true) data.keys = Object.fromEntries(Object.keys(config.data.keys).map((k) => [k, config.key(k)]).filter(([, k]) => k)); if (v.voices === true) data.voices = known.people;
      const box = await pack(data, v.password, kdf); if (box.length > LIMIT) return { ok: false, code: 'big' }; writeAtomic(r.filePath, box); return { file: path.basename(r.filePath) };
    },
    'import-pick': async () => { const r = await dialog.open(); if (r.canceled || !r.filePaths?.[0]) return { ok: false, code: 'canceled' }; if (fs.statSync(r.filePaths[0]).size > LIMIT) return { ok: false, code: 'big' }; picked = r.filePaths[0]; return { file: path.basename(picked) }; },
    import: async (v) => {
      if (!picked) return { ok: false, code: 'gone' }; const d = await unpack(fs.readFileSync(picked), v.password); backup(profile.dir, `${version}.importar`); // se não houver espaço para a cópia, não se mexe em nada
      const n = merge(d, { config, memory, chats, plugins, known, cleanPhrase }, { settings: v.settings === true, keys: v.keys === true, voices: v.voices === true }); picked = null; return { n, mcp: d.mcp, config: imported() };
    },
  };
  return async (action, v) => {
    if (!Object.hasOwn(actions, action)) return { ok: false, code: 'other' };
    try { const r = await actions[action](action === 'copy' ? v : v && typeof v === 'object' ? v : {}); return { ok: true, ...r, view: view() }; } catch (e) { return { ok: false, code: CODES.has(e.code) ? e.code : 'other', wait: e.wait || 0, view: view() }; }
  };
}
module.exports = { accountActions, own };
