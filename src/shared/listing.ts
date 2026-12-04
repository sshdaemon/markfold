import type { ReadText } from './read.ts';
import type { FoundFile } from './types.ts';

const MAX_DEPTH = 8;
const SKIPPED_FOLDERS = new Set(['node_modules']);
const MARKDOWN_FILE = /\.(md|markdown)$/i;
const LISTING_ROW = /addRow\((.*?)\);<\/script>/g;

export interface ListingRow {
  name: string;
  /** The name as it appears in a URL. */
  href: string;
  isFolder: boolean;
  size: number;
  modified: number;
}

interface Folder {
  path: string;
  url: string;
}

interface FolderEntries {
  folders: Folder[];
  files: FoundFile[];
}

export interface FolderScan {
  files: FoundFile[];
  /** Folders below the root that could not be read. */
  skippedFolders: number;
}

/**
 * Chrome shows a file:// folder as a page with one `addRow(...)` call per entry:
 * name, encoded name, is-folder, size, size text, modified time, modified text.
 */
export function parseListing(html: string): ListingRow[] {
  const rows: ListingRow[] = [];
  for (const match of html.matchAll(LISTING_ROW)) {
    const [name, href, isFolder, size, , modified] = JSON.parse(`[${match[1]}]`) as unknown[];
    if (typeof name !== 'string' || typeof href !== 'string') continue;
    rows.push({ name, href, isFolder: Boolean(isFolder), size: Number(size), modified: Number(modified) });
  }
  return rows;
}

function entriesOf(folder: Folder, rows: ListingRow[]): FolderEntries {
  const visible = rows.filter((row) => !row.name.startsWith('.'));
  return {
    folders: visible
      .filter((row) => row.isFolder && !SKIPPED_FOLDERS.has(row.name))
      .map((row) => ({ path: `${folder.path}${row.name}/`, url: `${folder.url}${row.href}/` })),
    files: visible
      .filter((row) => !row.isFolder && MARKDOWN_FILE.test(row.name))
      .map((row) => ({ path: folder.path + row.name, url: folder.url + row.href, size: row.size, modified: row.modified })),
  };
}

async function listFolder(folder: Folder, readText: ReadText): Promise<FolderEntries> {
  return entriesOf(folder, parseListing(await readText(folder.url)));
}

/**
 * Lists the markdown files below a folder, one level of folders at a time.
 * Fails when the folder itself cannot be read. A folder below it that cannot be read is skipped and counted.
 */
export async function findMarkdownFiles(baseUrl: string, readText: ReadText): Promise<FolderScan> {
  const files: FoundFile[] = [];
  let skippedFolders = 0;
  let level = [await listFolder({ path: '', url: baseUrl }, readText)];
  for (let depth = 1; ; depth += 1) {
    files.push(...level.flatMap((entries) => entries.files));
    const below = level.flatMap((entries) => entries.folders);
    if (depth === MAX_DEPTH || below.length === 0) break;
    const listed = await Promise.all(below.map((folder) => listFolder(folder, readText).catch(() => null)));
    level = listed.filter((entries) => entries !== null);
    skippedFolders += listed.length - level.length;
  }
  return { files, skippedFolders };
}
