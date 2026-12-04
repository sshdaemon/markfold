import { byId, create } from '../shared/dom.ts';
import { keepOnlyIndexes, loadIndex, refreshIndex } from '../shared/index-store.ts';
import { readText } from '../shared/read.ts';
import { getRoots, normalizeRoot, overlappingRoot, parentFolder, setRoots } from '../shared/settings.ts';
import { setUpBrowser } from './browse.ts';

const folderList = byId<HTMLUListElement>('folders');
const pathInput = byId<HTMLInputElement>('path');
const statusLine = byId<HTMLDivElement>('status');
const controls = [pathInput, byId<HTMLButtonElement>('add'), byId<HTMLButtonElement>('browse'), byId<HTMLButtonElement>('rebuild')];

let busy = false;

/**
 * Runs one change to the folder list at a time. Each of them reads the list, waits
 * for a slow folder read and writes the list back, so two at once would lose a change.
 */
async function exclusively(change: () => Promise<void>): Promise<void> {
  if (busy) return;
  busy = true;
  const buttons = [...controls, ...folderList.querySelectorAll('button')];
  for (const control of buttons) control.disabled = true;
  try {
    await change();
  } finally {
    busy = false;
    // The same buttons, not only the fixed ones: a change that ends early leaves the folder rows as they were.
    for (const control of buttons) control.disabled = false;
  }
}

function unreadableNote(skipped: number): string {
  return skipped > 0 ? ` ${skipped} folders or files in it could not be read.` : '';
}

async function folderRow(root: string): Promise<HTMLLIElement> {
  const index = await loadIndex(root);
  const remove = create('button', '', 'Remove');
  remove.addEventListener('click', () => void exclusively(() => removeFolder(root)));
  return create(
    'li',
    '',
    create('span', 'path', root),
    create('span', 'count', index ? `${index.files.length} docs` : 'not indexed'),
    remove,
  );
}

async function showFolders(): Promise<void> {
  const roots = await getRoots();
  if (roots.length === 0) {
    folderList.replaceChildren(create('li', '', create('span', 'empty', 'No folders yet.')));
    return;
  }
  folderList.replaceChildren(...(await Promise.all(roots.map(folderRow))));
}

/** Adds a folder once it has been read, so a mistyped path never lands in the list. */
async function addFolder(input: string): Promise<void> {
  if (!input.trim()) return;
  const root = normalizeRoot(input);
  const roots = await getRoots();
  const clash = overlappingRoot(roots, root);
  if (clash) {
    statusLine.textContent =
      clash === root ? `${root} is already in the list.` : `${root} overlaps ${clash}, which is already in the list.`;
    return;
  }
  statusLine.textContent = `Reading ${root}…`;
  try {
    const { index, skipped } = await refreshIndex(root, null, readText);
    const listed = [...roots, root];
    await setRoots(listed);
    await keepOnlyIndexes(listed);
    pathInput.value = '';
    statusLine.textContent = `Added ${root}: ${index.files.length} docs.${unreadableNote(skipped)}`;
  } catch (error) {
    console.error(error);
    statusLine.textContent = `Can't read ${root}. Check the path, and that "Allow access to file URLs" is on for this extension.`;
  }
  await showFolders();
}

async function removeFolder(root: string): Promise<void> {
  const roots = (await getRoots()).filter((other) => other !== root);
  await setRoots(roots);
  await keepOnlyIndexes(roots);
  statusLine.textContent = `Removed ${root}.`;
  await showFolders();
}

async function rebuild(): Promise<void> {
  const roots = await getRoots();
  statusLine.textContent = 'Reading the folders…';
  await keepOnlyIndexes(roots);
  const results = await Promise.allSettled(roots.map((root) => refreshIndex(root, null, readText)));
  const failed = roots.filter((_, i) => results[i]?.status === 'rejected');
  const docs = results.reduce((sum, result) => sum + (result.status === 'fulfilled' ? result.value.index.files.length : 0), 0);
  const unread = failed.length > 0 ? ` Can't read ${failed.join(', ')}.` : '';
  statusLine.textContent = `Indexed ${docs} docs in ${roots.length - failed.length} folders.${unread}`;
  await showFolders();
}

/** Where the folder chooser opens: beside the first folder in the list, or where home folders live. */
async function browseStart(): Promise<string> {
  const [first] = await getRoots();
  if (first) return parentFolder(first);
  return navigator.userAgent.includes('Mac') ? '/Users' : '/home';
}

const openBrowser = setUpBrowser((path) => void exclusively(() => addFolder(path)));

byId('add').addEventListener('click', () => void exclusively(() => addFolder(pathInput.value)));
byId('browse').addEventListener('click', () => void browseStart().then(openBrowser));
byId('rebuild').addEventListener('click', () => void exclusively(rebuild));
pathInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void exclusively(() => addFolder(pathInput.value));
});

void showFolders();
