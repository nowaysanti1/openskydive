'use strict';
// O que faz sozinho, o que pergunta e o que nunca faz. Só pode apertar as regras: as confirmações de enviar, comprar,
// apagar ou mover ficheiros, usar o rato verdadeiro ou forçar o fecho, e a janela de administrador do Windows, existem sempre.
const GROUPS = {
  open: ['open_app', 'open_website', 'show_search_results', 'play_youtube'],
  files: ['find_files', 'open_file', 'summarize_file', 'move_file', 'trash_file'],
  close: ['close_app', 'minimize_app'],
  control: ['click', 'type_text', 'press_key', 'scroll', 'move_mouse', 'show_numbers'],
  media: ['media_control', 'set_volume'],
  pc: ['brightness', 'take_screenshot', 'lock_pc', 'power'],
  reminders: ['reminder'],
  memory: ['remember', 'set_user_name'],
};
const DEFAULT_PERMISSIONS = Object.fromEntries(Object.keys(GROUPS).map((g) => [g, 'auto']));
const LEVELS = ['auto', 'ask', 'never'];
const groupOf = (tool) => Object.keys(GROUPS).find((g) => GROUPS[g].includes(tool)) || null;
module.exports = { GROUPS, DEFAULT_PERMISSIONS, LEVELS, groupOf };
