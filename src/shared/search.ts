import type { IndexedDoc } from './types.ts';

const SNIPPET_LENGTH = 150;
const ARCHIVE_FOLDER = 'archive';
const ARCHIVE_PENALTY = 15;

/** Points for a word found in each part of a doc, best part first. */
const FIELD_SCORES = [
  ['name', 100],
  ['dir', 60],
  ['title', 50],
  ['headings', 30],
  ['text', 10],
] as const;

type Field = (typeof FIELD_SCORES)[number][0];

export interface SearchDoc extends IndexedDoc {
  name: string;
  /** The folder shown and searched: the path below the searched folder, after that folder's label if it has one. */
  dir: string;
  /** The middle part of a `name.kind.md` file name, or empty. */
  kind: string;
  archived: boolean;
  lower: Record<Field, string>;
}

export interface Hit {
  doc: SearchDoc;
  /** The line holding a word that matched only in the text, or empty. */
  snippet: string;
}

export interface SearchResult {
  total: number;
  hits: Hit[];
}

/**
 * Splits each path and makes the lower-case copies the search reads. With several
 * folders searched, the label says which one the files are from and leads their `dir`.
 */
export function prepare(files: IndexedDoc[], folderLabel = ''): SearchDoc[] {
  return files.map((file) => {
    const slash = file.path.lastIndexOf('/');
    const name = file.path.slice(slash + 1);
    const below = file.path.slice(0, Math.max(slash, 0));
    const dir = [folderLabel, below].filter(Boolean).join('/');
    return {
      ...file,
      name,
      dir,
      kind: /\.([a-z-]+)\.(md|markdown)$/i.exec(name)?.[1] ?? '',
      archived: below === ARCHIVE_FOLDER || below.startsWith(`${ARCHIVE_FOLDER}/`),
      lower: {
        name: name.toLowerCase(),
        dir: dir.toLowerCase(),
        title: file.title.toLowerCase(),
        headings: file.headings.toLowerCase(),
        text: file.text.toLowerCase(),
      },
    };
  });
}

export function tokenize(query: string): string[] {
  return query.toLowerCase().split(/\s+/).filter(Boolean);
}

function bestMatch(doc: SearchDoc, token: string): { field: Field; score: number } | null {
  for (const [field, score] of FIELD_SCORES) {
    if (doc.lower[field].includes(token)) return { field, score };
  }
  return null;
}

/** The score of a doc for the words, or null when one of them is nowhere in it. */
function scoreDoc(doc: SearchDoc, tokens: string[]): { score: number; textOnlyToken: string } | null {
  let score = doc.archived ? -ARCHIVE_PENALTY : 0;
  let textOnlyToken = '';
  for (const token of tokens) {
    const match = bestMatch(doc, token);
    if (!match) return null;
    if (match.field === 'text' && !textOnlyToken) textOnlyToken = token;
    score += match.score;
  }
  return { score, textOnlyToken };
}

function snippet(doc: SearchDoc, token: string): string {
  const at = doc.lower.text.indexOf(token);
  const lineStart = doc.lower.text.lastIndexOf('\n', at) + 1;
  const lineEnd = doc.lower.text.indexOf('\n', at);
  const line = doc.text.slice(lineStart, lineEnd < 0 ? undefined : lineEnd);
  if (line.length <= SNIPPET_LENGTH) return line.trim();
  const from = Math.max(0, at - lineStart - Math.floor(SNIPPET_LENGTH / 3));
  const cut = line.slice(from, from + SNIPPET_LENGTH).trim();
  return `${from > 0 ? '…' : ''}${cut}${from + SNIPPET_LENGTH < line.length ? '…' : ''}`;
}

function byRecent(a: SearchDoc, b: SearchDoc): number {
  return b.modified - a.modified;
}

/**
 * Every word must match somewhere in a doc. Docs rank by where the words matched,
 * then by how recently they changed. With no words, the most recent docs come first.
 */
export function search(docs: SearchDoc[], query: string, limit: number): SearchResult {
  const tokens = tokenize(query);
  if (tokens.length === 0) {
    const recent = [...docs].sort(byRecent);
    return { total: recent.length, hits: recent.slice(0, limit).map((doc) => ({ doc, snippet: '' })) };
  }
  const scored = [];
  for (const doc of docs) {
    const result = scoreDoc(doc, tokens);
    if (result) scored.push({ doc, ...result });
  }
  scored.sort((a, b) => b.score - a.score || byRecent(a.doc, b.doc));
  return {
    total: scored.length,
    hits: scored.slice(0, limit).map(({ doc, textOnlyToken }) => ({
      doc,
      snippet: textOnlyToken ? snippet(doc, textOnlyToken) : '',
    })),
  };
}
