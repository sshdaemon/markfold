const ROOT_KEY = 'root';

export function normalizeRoot(root: string): string {
  const trimmed = root.trim().replace(/\/+$/, '');
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
}

/** The file:// address of a folder, with the trailing slash folder listings need. */
export function folderUrl(root: string): string {
  return `file://${root.split('/').map(encodeURIComponent).join('/')}/`;
}

export async function getRoot(): Promise<string | null> {
  const stored = await chrome.storage.local.get(ROOT_KEY);
  const root: unknown = stored[ROOT_KEY];
  return typeof root === 'string' && root ? root : null;
}

export async function setRoot(root: string): Promise<string> {
  const normalized = normalizeRoot(root);
  await chrome.storage.local.set({ [ROOT_KEY]: normalized });
  return normalized;
}
