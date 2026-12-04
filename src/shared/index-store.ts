import { findMarkdownFiles } from './listing.ts';
import { describeMarkdown } from './markdown-meta.ts';
import type { ReadText } from './read.ts';
import { folderUrl } from './settings.ts';
import type { DocIndex, FoundFile, IndexedDoc } from './types.ts';

const DB_NAME = 'markfold';
const STORE = 'kv';
/** Each folder's index is stored under this prefix followed by the folder's path. */
const KEY_PREFIX = 'index:';
const READ_CONCURRENCY = 16;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  } finally {
    db.close();
  }
}

function keyOf(root: string): string {
  return KEY_PREFIX + root;
}

export async function loadIndex(root: string): Promise<DocIndex | null> {
  const index = await withStore<DocIndex | undefined>('readonly', (store) => store.get(keyOf(root)));
  return index ?? null;
}

/** Deletes every stored index that is not for one of the given folders. */
export async function keepOnlyIndexes(roots: string[]): Promise<void> {
  const wanted = new Set(roots.map(keyOf));
  const keys = await withStore('readonly', (store) => store.getAllKeys());
  for (const key of keys.filter((stored) => !wanted.has(String(stored)))) {
    await withStore('readwrite', (store) => store.delete(key));
  }
}

async function mapPool<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next;
      next += 1;
      results[i] = await fn(items[i] as T);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

function unchanged(previous: IndexedDoc | undefined, file: FoundFile): previous is IndexedDoc {
  return previous?.modified === file.modified && previous.size === file.size;
}

export interface Refresh {
  index: DocIndex;
  /** Whether the index differs from the one it was built from. */
  changed: boolean;
  /** Folders and files that could not be read. */
  skipped: number;
}

/**
 * Lists the folder and reads only the files whose size or modified time differs
 * from the given index. A file that cannot be read keeps its previous entry, if it has one.
 */
export async function buildIndex(root: string, cached: DocIndex | null, readText: ReadText): Promise<Refresh> {
  const known = new Map((cached?.files ?? []).map((file) => [file.path, file]));
  const scan = await findMarkdownFiles(folderUrl(root), readText);
  let reread = 0;
  let unreadable = 0;
  const docs = await mapPool(scan.files, READ_CONCURRENCY, async (file): Promise<IndexedDoc | null> => {
    const previous = known.get(file.path);
    if (unchanged(previous, file)) return previous;
    try {
      const text = await readText(file.url);
      reread += 1;
      return { ...file, ...describeMarkdown(text), text };
    } catch {
      unreadable += 1;
      return previous ?? null;
    }
  });
  const files = docs.filter((doc) => doc !== null);
  return {
    index: { root, files },
    changed: reread > 0 || files.length !== known.size,
    skipped: scan.skippedFolders + unreadable,
  };
}

/** Builds the index again and saves it when anything changed, or when there was none to start from. */
export async function refreshIndex(root: string, cached: DocIndex | null, readText: ReadText): Promise<Refresh> {
  const refresh = await buildIndex(root, cached, readText);
  if (refresh.changed || !cached) await withStore('readwrite', (store) => store.put(refresh.index, keyOf(root)));
  return refresh;
}
