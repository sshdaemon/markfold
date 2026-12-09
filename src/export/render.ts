import { statSync } from 'node:fs';
import { basename, extname, resolve } from 'node:path';
import MarkdownIt, { type Token } from 'markdown-it';
import { createSlugger } from '../viewer/headings.ts';

export interface Heading {
  level: number;
  text: string;
  slug: string;
  /** First and past-the-end source line of the heading's section. */
  start: number;
  end: number;
}

export interface PageImage {
  /** Path the page loads it from, next to the page: `images/1-shot.png`. */
  as: string;
  /** The image file on disk. */
  path: string;
  bytes: number;
}

export interface Rendered {
  title: string;
  /** Markup of the doc's body, without its title heading. */
  body: string;
  /** The headings the chosen sections start at, as the doc writes them. Empty for the whole doc. */
  excerpt: string[];
  /** Their anchors, which tell apart headings with the same text. */
  excerptAnchors: string[];
  /** The second- and third-level headings of what was rendered, for the contents panel. */
  sections: { id: string; text: string; level: number }[];
  diagrams: number;
  /** Local images the page loads, to be written next to it. */
  images: PageImage[];
  /** Links to local files, and links to headings the page does not have. */
  droppedLinks: string[];
  /** Images left out: remote, missing, too big, of an unknown type, or not kept at all. */
  droppedImages: string[];
}

export interface RenderOptions {
  /** Headings to keep, by text or anchor, each with everything under it. Empty keeps the whole doc. */
  sections?: string[];
  /** Folder that relative image paths start from. */
  baseDir: string;
  /** Title when the doc has no first-level heading. */
  fallbackTitle: string;
  /** Keep local images as files next to the page. Without it every image is replaced by its alt text. */
  keepImages?: boolean;
}

const IMAGE_TYPES = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const FRONT_MATTER = /^---\r?\n[\s\S]*?\r?\n---\r?\n/;
const KEPT_LINK = /^(https?:|mailto:|#)/i;
const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
/** Tags a doc may use, only without attributes, so nothing in them can run or restyle the page. */
const ALLOWED_TAG =
  /^<\/?(br|hr|details|summary|sup|sub|kbd|b|i|em|strong|code|u|s|del|ins|mark|small|p|ul|ol|li|blockquote|div|span|table|thead|tbody|tr|th|td)\s*\/?>$/i;

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Keeps allowed bare tags, drops comments and escapes everything else. */
export function cleanHtml(html: string): string {
  return html
    .replace(HTML_COMMENT, '')
    .split(/(<[^>]*>)/)
    .map((part) => {
      if (ALLOWED_TAG.test(part)) return part.toLowerCase().replace(/\s+/g, '');
      // Text between tags may hold entities such as &nbsp;, which are harmless.
      return part.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    })
    .join('');
}

function inlineText(token: Token | undefined): string {
  return (token?.children ?? [])
    .filter((child) => child.type === 'text' || child.type === 'code_inline')
    .map((child) => child.content)
    .join('');
}

function createMarkdown() {
  const markdown = new MarkdownIt({ html: true, linkify: true });
  const rules = markdown.renderer.rules;
  rules.html_block = (tokens, i) => cleanHtml(tokens[i]?.content ?? '');
  rules.html_inline = (tokens, i) => cleanHtml(tokens[i]?.content ?? '');
  rules.table_open = () => '<div class="scroll"><table>\n';
  rules.table_close = () => '</table></div>\n';
  rules.fence = (tokens, i) => {
    const token = tokens[i];
    const language = (token?.info ?? '').trim().split(/\s+/)[0] ?? '';
    const code = escapeHtml(token?.content ?? '');
    if (language === 'mermaid') return `<pre class="mermaid">${code}</pre>\n`;
    const label = /^[\w+-]+$/.test(language) ? ` class="language-${language}"` : '';
    return `<pre><code${label}>${code}</code></pre>\n`;
  };
  return markdown;
}

const markdown = createMarkdown();

/** The doc's tokens, each heading with its anchor set, and its headings with the source lines their sections cover. */
function parseDoc(text: string): { tokens: Token[]; headings: Heading[] } {
  const source = stripFrontMatter(text);
  const tokens = markdown.parse(source, {});
  const lineCount = source.split('\n').length;
  const slug = createSlugger();
  const headings: Heading[] = [];
  tokens.forEach((token, i) => {
    if (token.type !== 'heading_open' || !token.map) return;
    const words = inlineText(tokens[i + 1]);
    const anchor = slug(words);
    token.attrSet('id', anchor);
    headings.push({ level: Number(token.tag.slice(1)), text: words, slug: anchor, start: token.map[0], end: lineCount });
  });
  headings.forEach((heading, i) => {
    const next = headings.slice(i + 1).find((later) => later.level <= heading.level);
    if (next) heading.end = next.start;
  });
  return { tokens, headings };
}

/** Every heading of the doc, with the source lines its section covers. Lines inside code fences are not headings. */
export function listHeadings(text: string): Heading[] {
  return parseDoc(text).headings;
}

function stripFrontMatter(text: string): string {
  return text.replace(FRONT_MATTER, '');
}

/** The headings one per line, indented by level, with the anchor after a text more than one heading has. */
export function formatHeadings(headings: Heading[]): string {
  const repeated = (text: string) => headings.filter((heading) => heading.text === text).length > 1;
  return headings
    .map((heading) => {
      const anchor = repeated(heading.text) ? `  (#${heading.slug})` : '';
      return `${'  '.repeat(heading.level - 1)}${heading.text}${anchor}`;
    })
    .join('\n');
}

/**
 * `#anchor` names a heading by its anchor alone. Any other name is a heading's text, then an anchor,
 * then a part of one heading's text; a text that several headings share matches none of them.
 */
function matchHeading(headings: Heading[], wanted: string): Heading | undefined {
  const name = wanted.trim().toLowerCase();
  if (/^#[^\s#]/.test(name)) return headings.find((heading) => heading.slug === name.slice(1));
  const key = name.replace(/^#+\s*/, '');
  const exact = headings.filter((heading) => heading.text.toLowerCase() === key);
  if (exact.length > 0) return exact.length === 1 ? exact[0] : undefined;
  const partial = headings.filter((heading) => heading.text.toLowerCase().includes(key));
  return headings.find((heading) => heading.slug === key) ?? (partial.length === 1 ? partial[0] : undefined);
}

function findHeading(headings: Heading[], wanted: string): Heading {
  const found = matchHeading(headings, wanted);
  if (!found) {
    throw new Error(
      `No single heading matches "${wanted}". Name it by its text or, where a text repeats, by its #anchor:\n${formatHeadings(headings)}`,
    );
  }
  return found;
}

/** The chosen sections in doc order, each once, and none that another chosen section already holds. */
export function pickSections(headings: Heading[], wanted: string[]): Heading[] {
  const sorted = wanted.map((name) => findHeading(headings, name)).sort((a, b) => a.start - b.start);
  const picked: Heading[] = [];
  let covered = -1;
  for (const heading of sorted) {
    if (heading.start < covered) continue;
    picked.push(heading);
    covered = heading.end;
  }
  return picked;
}

/** Where a local image is, if it is one the page can load. */
function localImage(src: string, baseDir: string): { path: string; bytes: number } | null {
  if (/^[a-z][a-z+.-]*:/i.test(src) || src.startsWith('//')) return null;
  const file = src.split(/[?#]/)[0] ?? '';
  if (!IMAGE_TYPES.has(extname(file).toLowerCase())) return null;
  try {
    const path = resolve(baseDir, decodeURIComponent(file));
    const { size } = statSync(path);
    return size <= MAX_IMAGE_BYTES ? { path, bytes: size } : null;
  } catch {
    return null;
  }
}

/** Top-level blocks that start inside one of the ranges, with everything inside them. */
function keepBlocks(tokens: Token[], ranges: Heading[]): Token[] {
  const kept: Token[] = [];
  let depth = 0;
  let keep = true;
  for (const token of tokens) {
    if (depth === 0 && token.map && ranges.length > 0) {
      const line = token.map[0];
      keep = ranges.some((range) => line >= range.start && line < range.end);
    }
    if (keep) kept.push(token);
    depth += token.nesting;
  }
  return kept;
}

function asText(token: Token, content: string): void {
  Object.assign(token, { type: 'text', tag: '', content, children: null });
}

/** Unlinks links that lead nowhere on the page, sets up local images and counts what is shown. */
function rewrite(tokens: Token[], options: RenderOptions, result: Rendered): void {
  const ids = new Set(tokens.filter((token) => token.type === 'heading_open').map((token) => String(token.attrGet('id'))));
  const leadsSomewhere = (href: string): boolean => {
    if (!KEPT_LINK.test(href)) return false;
    if (!href.startsWith('#')) return true;
    try {
      return ids.has(decodeURIComponent(href.slice(1)));
    } catch {
      return ids.has(href.slice(1));
    }
  };
  tokens.forEach((token, i) => {
    const level = token.type === 'heading_open' ? Number(token.tag.slice(1)) : 0;
    if (level === 2 || level === 3) result.sections.push({ id: String(token.attrGet('id')), text: inlineText(tokens[i + 1]), level });
    if (token.type === 'fence' && token.info.trim().split(/\s+/)[0] === 'mermaid') result.diagrams += 1;
    const openLinks: boolean[] = [];
    for (const child of token.children ?? []) {
      if (child.type === 'link_open') {
        const href = String(child.attrGet('href') ?? '');
        const kept = leadsSomewhere(href);
        openLinks.push(kept);
        if (!kept) {
          result.droppedLinks.push(href);
          asText(child, '');
        }
      } else if (child.type === 'link_close') {
        if (openLinks.pop() === false) asText(child, '');
      } else if (child.type === 'image') {
        const src = String(child.attrGet('src') ?? '');
        const found = options.keepImages ? localImage(src, options.baseDir) : null;
        if (!found) {
          result.droppedImages.push(src);
          asText(child, child.content ? `[${child.content}]` : '');
          continue;
        }
        let image = result.images.find((kept) => kept.path === found.path);
        if (!image) {
          const name = basename(found.path).replace(/[^\w.-]+/g, '-');
          image = { as: `images/${result.images.length + 1}-${name}`, ...found };
          result.images.push(image);
        }
        child.attrSet('src', image.as);
      }
    }
  });
}

/** Renders a markdown doc, or the chosen sections of it, to page-ready markup that runs no code of its own. */
export function renderMarkdown(text: string, options: RenderOptions): Rendered {
  // The whole doc is parsed so each heading keeps the anchor it has in the doc, excerpt or not.
  const { tokens, headings } = parseDoc(text);
  const title = headings.find((heading) => heading.level === 1)?.text || options.fallbackTitle;
  const picked = pickSections(headings, options.sections ?? []);
  // The page prints the title itself, so the doc's own title heading is left out.
  const titleAt = tokens.findIndex((token) => token.type === 'heading_open' && token.tag === 'h1');
  if (titleAt >= 0 && inlineText(tokens[titleAt + 1]) === title) tokens.splice(titleAt, 3);
  const kept = keepBlocks(tokens, picked);
  const result: Rendered = {
    title,
    body: '',
    excerpt: picked.map((heading) => heading.text),
    excerptAnchors: picked.map((heading) => heading.slug),
    sections: [],
    diagrams: 0,
    images: [],
    droppedLinks: [],
    droppedImages: [],
  };
  rewrite(kept, options, result);
  result.body = markdown.renderer.render(kept, markdown.options, {});
  return result;
}
