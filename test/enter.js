'use strict';
// Os testes que não são sobre a conta começam já com os dados abertos, na pasta de teste, sem passar pela página de entrada. Só existe aqui: a app não tem nenhum atalho destes.
const { safeStorage } = require('electron'), profile = require('../src/profile'), { Accounts } = require('../src/vault'), { prepare } = require('../src/saves');
profile.openProfile = async ({ root, safe = safeStorage, version }) => ({ accounts: new Accounts({ dir: root, safe }), id: null, key: null, dir: root, safe, root, outer: safe, backup: prepare(root, version) });
