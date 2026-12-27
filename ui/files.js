'use strict';
/* Lista de ficheiros na conversa, com botões, e as pastas a mais nas Definições */
const FILE_KIND = [[/^pdf$/, 'PDF'], [/^(docx?|odt|rtf|pages)$/, 'Word'], [/^(xlsx?|ods|csv)$/, 'Excel'], [/^(pptx?|ppsx?|odp)$/, 'PPT']];
const weight = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(b < 10485760 ? 1 : 0)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`).replace('.', config.language === 'en' ? '.' : ',');
const fileFolder = (f) => f.split(' › ').map((x) => (x.startsWith('@') ? t(`f_${x.slice(1)}`) : x)).join(' › ');
async function fileAct(action, id) { const r = await sky.file(action, id); if (r) addLine('note', r); }
function addFiles({ files, more, cut }) {
  for (const old of document.querySelectorAll('.files:not(.old)')) old.classList.add('old');
  const list = make('ol', { className: 'files' }, ...files.map((f, i) => {
    const ext = /\.(\w+)$/.exec(f.name)?.[1]?.toLowerCase() || '', kind = FILE_KIND.find(([re]) => re.test(ext))?.[1] || ext.slice(0, 4).toUpperCase() || '?';
    const act = (key, fn) => { const b = make('button', { type: 'button', className: 'link', textContent: t(key) }); b.setAttribute('aria-label', `${t(key)}: ${f.name}`); b.addEventListener('click', fn); return b; };
    return make('li', {}, make('b', { textContent: i + 1 }), make('span', { className: 'kind', textContent: kind }),
      make('div', {}, make('strong', { textContent: f.name, title: f.name }), make('small', { textContent: `${fileFolder(f.folder)} · ${new Date(f.time).toLocaleDateString(config.language === 'en' ? 'en-GB' : 'pt-PT', { day: 'numeric', month: 'short', year: 'numeric' })} · ${weight(f.size)}` }),
        make('span', { className: 'acts' }, ...(f.opens ? [act('fileOpen', () => fileAct('open', f.id))] : []), ...(f.readable ? [act('fileSum', async () => { const p = await sky.file('pin', f.id); if (p) sky.text(t('fileSumSay', p.name)); })] : []), act('fileReveal', () => fileAct('reveal', f.id)))));
  }));
  $('log').append(list);
  if (more || cut) addLine('note', [more ? t('fileMore', more) : '', cut ? t('fileCut') : ''].filter(Boolean).join(' '));
  scrollLog();
}
function renderFolders() {
  $('file-folders').replaceChildren(...config.fileFolders.map((d) => {
    const b = make('button', { type: 'button', className: 'link', textContent: t('removeFolder') }); b.setAttribute('aria-label', `${t('removeFolder')}: ${d}`);
    b.addEventListener('click', async () => { config = await sky.file('unfolder', d); renderFolders(); $('add-folder').focus(); }); return make('li', {}, make('span', { textContent: d }), b);
  }));
  $('add-folder').disabled = config.fileFolders.length >= 10;
}
$('add-folder').addEventListener('click', async () => { config = await sky.file('folder'); renderFolders(); });
sky.onEvent(({ type, data }) => { if (type === 'files') addFiles(data); });
