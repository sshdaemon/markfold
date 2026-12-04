/** A heading's anchor, built the way GitHub builds it. */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/** Returns a function that gives each heading a unique anchor: `intro`, `intro-1`, `intro-2`. */
export function createSlugger(): (text: string) => string {
  const used = new Map<string, number>();
  return (text) => {
    const base = slugify(text) || 'section';
    const seen = used.get(base) ?? 0;
    used.set(base, seen + 1);
    return seen > 0 ? `${base}-${seen}` : base;
  };
}

export function addHeadingIds(root: ParentNode): void {
  const slug = createSlugger();
  for (const heading of root.querySelectorAll('h1, h2, h3, h4, h5, h6')) {
    heading.id = slug(heading.textContent ?? '');
  }
}

/** The element a URL fragment points at. A fragment that is not valid percent-encoding is looked up as written. */
export function headingForHash(hash: string): HTMLElement | null {
  const raw = hash.slice(1);
  if (!raw) return null;
  try {
    return document.getElementById(decodeURIComponent(raw));
  } catch {
    return document.getElementById(raw);
  }
}
