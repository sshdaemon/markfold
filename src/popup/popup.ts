import { byId, create } from '../shared/dom.ts';
import { loadIndex, type Refresh, refreshIndex } from '../shared/index-store.ts';
import { readText } from '../shared/read.ts';
import { type Hit, prepare, search, type SearchDoc, tokenize } from '../shared/search.ts';
import { folderLabels, getRoots } from '../shared/settings.ts';
import type { DocIndex } from '../shared/types.ts';
import { splitMatches } from './highlight.ts';

const MAX_RESULTS = 50;

const queryInput = byId<HTMLInputElement>('query');
const resultsList = byId<HTMLUListElement>('results');
const notice = byId<HTMLDivElement>('notice');
const statusLine = byId<HTMLSpanElement>('status');

/** Short names of the searched folders. Empty when there is only one, which needs no name. */
let labels = new Map<string, string>();
let docs: SearchDoc[] = [];
let hits: Hit[] = [];
let active = 0;
let total = 0;
/** Appended to the count in the status line. */
let statusNote = '';

function highlighted(text: string, tokens: string[]): DocumentFragment {
  const fragment = document.createDocumentFragment();
  for (const part of splitMatches(text, tokens)) {
    fragment.append(part.match ? create('mark', '', part.text) : part.text);
  }
  return fragment;
}

function resultRow(hit: Hit, tokens: string[], position: number): HTMLLIElement {
  const { doc } = hit;
  const line = create('div', 'line', create('span', 'name', highlighted(doc.name, tokens)));
  if (doc.kind) line.append(create('span', 'badge', doc.kind));
  const row = create('li', '', line);
  const where = [doc.dir, doc.title].filter(Boolean).join(' · ');
  if (where) row.append(create('div', 'dir', highlighted(where, tokens)));
  if (hit.snippet) row.append(create('div', 'snippet', highlighted(hit.snippet, tokens)));
  row.addEventListener('click', () => void openHit(position));
  row.addEventListener('mousemove', () => setActive(position, false));
  return row;
}

function setActive(position: number, scrollIntoView: boolean): void {
  if (hits.length === 0) return;
  active = (position + hits.length) % hits.length;
  [...resultsList.children].forEach((row, i) => row.classList.toggle('active', i === active));
  if (scrollIntoView) resultsList.children[active]?.scrollIntoView({ block: 'nearest' });
}

function showNotice(message: string, button?: HTMLButtonElement): void {
  notice.replaceChildren(message);
  if (button) notice.append(document.createElement('br'), button);
  notice.hidden = false;
}

function actionButton(label: string, onClick: () => void): HTMLButtonElement {
  const button = create('button', '', label);
  button.addEventListener('click', onClick);
  return button;
}

function showStatus(note: string): void {
  statusNote = note;
  const count = tokenize(queryInput.value).length > 0 ? `${total} of ${docs.length} docs` : `${docs.length} docs`;
  statusLine.textContent = note ? `${count} · ${note}` : count;
}

/**
 * Shows the hits for the current query. The selection goes back to the first hit,
 * unless it is to stay on the doc it was on, as when the list changes under the user.
 */
function render(keepSelection = false): void {
  const selectedUrl = keepSelection ? hits[active]?.doc.url : undefined;
  const tokens = tokenize(queryInput.value);
  const found = search(docs, queryInput.value, MAX_RESULTS);
  hits = found.hits;
  total = found.total;
  resultsList.replaceChildren(...hits.map((hit, i) => resultRow(hit, tokens, i)));
  setActive(Math.max(0, hits.findIndex((hit) => hit.doc.url === selectedUrl)), true);
  notice.hidden = true;
  if (docs.length > 0 && hits.length === 0) showNotice('No docs match.');
  showStatus(statusNote);
}

function showIndexes(indexes: DocIndex[], note: string): void {
  docs = indexes.flatMap((index) => prepare(index.files, labels.get(index.root)));
  statusNote = note;
  render(true);
}

async function openHit(position: number): Promise<void> {
  const hit = hits[position];
  if (!hit) return;
  await chrome.tabs.create({ url: hit.doc.url });
  window.close();
}

function openSettings(): void {
  void chrome.runtime.openOptionsPage();
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.key === 'ArrowDown') setActive(active + 1, true);
  else if (event.key === 'ArrowUp') setActive(active - 1, true);
  else if (event.key === 'Enter') void openHit(active);
  else return;
  event.preventDefault();
}

interface Refreshed {
  indexes: DocIndex[];
  changed: boolean;
  skipped: number;
  /** Folders that could not be read at all. Their stored index, if any, is still searched. */
  failed: string[];
}

function gather(roots: string[], cached: (DocIndex | null)[], settled: PromiseSettledResult<Refresh>[]): Refreshed {
  const refreshed: Refreshed = { indexes: [], changed: false, skipped: 0, failed: [] };
  settled.forEach((result, i) => {
    const previous = cached[i] ?? null;
    if (result.status === 'rejected') {
      console.error(result.reason);
      refreshed.failed.push(roots[i] as string);
      if (previous) refreshed.indexes.push(previous);
      return;
    }
    refreshed.indexes.push(result.value.index);
    refreshed.skipped += result.value.skipped;
    refreshed.changed ||= result.value.changed || !previous;
  });
  return refreshed;
}

function refreshNote({ failed, skipped }: Refreshed): string {
  const unread = failed.map((root) => labels.get(root) ?? root).join(', ');
  return [unread ? `can't read ${unread}` : '', skipped > 0 ? `${skipped} unreadable` : ''].filter(Boolean).join(' · ');
}

async function showFolders(roots: string[]): Promise<void> {
  if (roots.length > 1) labels = folderLabels(roots);
  const cached = await Promise.all(roots.map(loadIndex));
  const stored = cached.filter((index) => index !== null);
  if (stored.length > 0) showIndexes(stored, 'checking for changes…');
  else statusLine.textContent = 'Reading the folders…';

  const settled = await Promise.allSettled(roots.map((root, i) => refreshIndex(root, cached[i] ?? null, readText)));
  const refreshed = gather(roots, cached, settled);
  const note = refreshNote(refreshed);
  // An unchanged list is left alone, so the selection does not move under the user.
  if (refreshed.changed) showIndexes(refreshed.indexes, note);
  else showStatus(note);
  if (docs.length === 0 && refreshed.failed.length > 0) {
    showNotice(`Can't read ${refreshed.failed.join(', ')}. Check the folders in Settings.`);
  }
}

async function start(): Promise<void> {
  if (!(await chrome.extension.isAllowedFileSchemeAccess())) {
    const openExtensionPage = (): void => {
      void chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
    };
    showNotice(
      'Turn on "Allow access to file URLs" for Markfold, then open this again.',
      actionButton('Open extension settings', openExtensionPage),
    );
    return;
  }
  const roots = await getRoots();
  if (roots.length === 0) {
    showNotice('Add a folder to search.', actionButton('Open settings', openSettings));
    return;
  }
  await showFolders(roots);
}

queryInput.addEventListener('input', () => render());
document.addEventListener('keydown', onKeyDown);
byId('settings').addEventListener('click', (event) => {
  event.preventDefault();
  openSettings();
});

void start();
