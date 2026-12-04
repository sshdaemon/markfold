export type ReadText = (url: string) => Promise<string>;

/** Local reads take milliseconds. A read still pending after this long is a folder or file the browser cannot open. */
const READ_TIMEOUT_MS = 4000;

/** Reads a file:// address. Works only in extension pages and the service worker, with file access on. */
export const readText: ReadText = async (url) => {
  const response = await fetch(url, { signal: AbortSignal.timeout(READ_TIMEOUT_MS) });
  return response.text();
};
