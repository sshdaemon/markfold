/** A heading's anchor, built the way GitHub builds it. */
export function slugify(text: string): string {
  return text
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

/**
 * Returns a function that gives each heading a unique anchor: `intro`, `intro-1`, `intro-2`.
 * Like GitHub, it skips an anchor another heading already has, so `Notes`, `Notes`, `Notes 1`
 * get `notes`, `notes-1`, `notes-1-1`.
 */
export function createSlugger(): (text: string) => string {
  const repeats = new Map<string, number>();
  return (text) => {
    const base = slugify(text) || 'section';
    let count = repeats.get(base) ?? 0;
    let slug = base;
    while (repeats.has(slug)) {
      count += 1;
      slug = `${base}-${count}`;
    }
    repeats.set(base, count);
    repeats.set(slug, 0);
    return slug;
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
