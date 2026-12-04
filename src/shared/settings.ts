const ROOTS_KEY = 'roots';
/** Where the single folder of earlier versions was kept. */
const LEGACY_ROOT_KEY = 'root';

/**
 * The one spelling of a typed path: absolute, no doubled or trailing slashes, and
 * `.` and `..` parts resolved. Two spellings of one folder must compare equal,
 * or the overlap check would let the same folder in twice.
 */
export function normalizeRoot(root: string): string {
  const parts: string[] = [];
  for (const part of root.trim().split('/')) {
    if (part === '..') parts.pop();
    else if (part && part !== '.') parts.push(part);
  }
  return `/${parts.join('/')}`;
}

/** The file:// address of a folder, with the trailing slash folder listings need. */
export function folderUrl(root: string): string {
  const path = root === '/' ? '' : root;
  return `file://${path.split('/').map(encodeURIComponent).join('/')}/`;
}

export function parentFolder(path: string): string {
  return path.slice(0, path.lastIndexOf('/')) || '/';
}

export function childFolder(path: string, name: string): string {
  return path === '/' ? `/${name}` : `${path}/${name}`;
}

function isInside(path: string, folder: string): boolean {
  return folder === '/' || path.startsWith(`${folder}/`);
}

/** The folder in the list that is the candidate, contains it or lies inside it. Searching both would list docs twice. */
export function overlappingRoot(roots: string[], candidate: string): string | null {
  return roots.find((root) => root === candidate || isInside(root, candidate) || isInside(candidate, root)) ?? null;
}

function tail(root: string, parts: number): string {
  return root.split('/').filter(Boolean).slice(-parts).join('/') || '/';
}

/** A short name for each folder: its last part, with as many parent parts as it takes to tell two folders apart. */
export function folderLabels(roots: string[]): Map<string, string> {
  const labels = new Map<string, string>();
  for (const root of roots) {
    const depth = root.split('/').filter(Boolean).length;
    let parts = 1;
    while (parts < depth && roots.some((other) => other !== root && tail(other, parts) === tail(root, parts))) {
      parts += 1;
    }
    labels.set(root, tail(root, parts));
  }
  return labels;
}

export async function getRoots(): Promise<string[]> {
  const stored = await chrome.storage.local.get([ROOTS_KEY, LEGACY_ROOT_KEY]);
  const roots: unknown = stored[ROOTS_KEY];
  if (Array.isArray(roots)) return roots.filter((root) => typeof root === 'string');
  const legacy: unknown = stored[LEGACY_ROOT_KEY];
  return typeof legacy === 'string' && legacy ? [legacy] : [];
}

export async function setRoots(roots: string[]): Promise<void> {
  await chrome.storage.local.set({ [ROOTS_KEY]: roots });
}
