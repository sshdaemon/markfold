import { byId } from '../shared/dom.ts';
import { clearIndex, refreshIndex } from '../shared/index-store.ts';
import { readText } from '../shared/read.ts';
import { getRoot, setRoot } from '../shared/settings.ts';

const rootInput = byId<HTMLInputElement>('root');
const statusLine = byId<HTMLDivElement>('status');

async function rebuild(): Promise<void> {
  const root = await getRoot();
  if (!root) {
    statusLine.textContent = 'Enter a folder first.';
    return;
  }
  statusLine.textContent = `Reading ${root}…`;
  try {
    await clearIndex();
    const { index, skipped } = await refreshIndex(root, null, readText);
    const unreadable = skipped > 0 ? ` ${skipped} folders or files could not be read.` : '';
    statusLine.textContent = `Indexed ${index.files.length} docs in ${root}.${unreadable}`;
  } catch (error) {
    console.error(error);
    statusLine.textContent = `Can't read ${root}. Check the path, and that "Allow access to file URLs" is on for this extension.`;
  }
}

async function save(): Promise<void> {
  if (!rootInput.value.trim()) return;
  rootInput.value = await setRoot(rootInput.value);
  await rebuild();
}

byId('save').addEventListener('click', () => void save());
byId('rebuild').addEventListener('click', () => void rebuild());
rootInput.addEventListener('keydown', (event) => {
  if (event.key === 'Enter') void save();
});

void getRoot().then((root) => {
  rootInput.value = root ?? '';
});
