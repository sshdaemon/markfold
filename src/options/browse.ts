import { byId, create } from '../shared/dom.ts';
import { parseListing } from '../shared/listing.ts';
import { readText } from '../shared/read.ts';
import { childFolder, folderUrl, parentFolder } from '../shared/settings.ts';

/**
 * A folder chooser built on Chrome's file:// folder listings. The system's own
 * folder dialog cannot be used here: it never tells an extension the folder's path.
 * Returns the function that opens it at a folder.
 */
export function setUpBrowser(onChoose: (path: string) => void): (start: string) => void {
  const dialog = byId<HTMLDialogElement>('browser');
  const pathLine = byId<HTMLDivElement>('browser-path');
  const list = byId<HTMLUListElement>('browser-list');
  const message = byId<HTMLDivElement>('browser-message');
  const useButton = byId<HTMLButtonElement>('browser-use');
  /** The folder whose listing is shown, or null until the first one is. */
  let current: string | null = null;
  /** The folder Up starts from: the one shown, or while none is, the last one asked for. */
  let position = '/';
  let latestRequest = 0;

  /**
   * Shows a folder's subfolders. A folder that cannot be read leaves the dialog where it was.
   * Only the answer to the latest click counts, since a slow read can land after a later one.
   */
  async function open(path: string): Promise<void> {
    latestRequest += 1;
    const request = latestRequest;
    let names: string[];
    try {
      const rows = parseListing(await readText(folderUrl(path)));
      names = rows.filter((row) => row.isFolder && !row.name.startsWith('.')).map((row) => row.name);
    } catch {
      if (request !== latestRequest) return;
      message.textContent = `Can't open ${path}.`;
      // With nothing shown yet, move to the folder that failed, so Up can climb to one that opens.
      if (current === null) {
        position = path;
        pathLine.textContent = path;
      }
      return;
    }
    if (request !== latestRequest) return;
    current = path;
    position = path;
    useButton.disabled = false;
    pathLine.textContent = path;
    message.textContent = names.length === 0 ? 'No folders in here.' : '';
    names.sort((a, b) => a.localeCompare(b));
    const rows = names.map((name) => {
      const button = create('button', '', name);
      button.addEventListener('click', () => void open(childFolder(path, name)));
      return create('li', '', button);
    });
    list.replaceChildren(...rows);
  }

  byId('browser-up').addEventListener('click', () => void open(parentFolder(position)));
  byId('browser-cancel').addEventListener('click', () => dialog.close());
  useButton.addEventListener('click', () => {
    if (current === null) return;
    dialog.close();
    onChoose(current);
  });

  return (start) => {
    current = null;
    position = start;
    useButton.disabled = true;
    pathLine.textContent = start;
    list.replaceChildren();
    message.textContent = '';
    dialog.showModal();
    void open(start);
  };
}
