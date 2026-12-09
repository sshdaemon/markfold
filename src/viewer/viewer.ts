import MarkdownIt from 'markdown-it';
import { create } from '../shared/dom.ts';
import { READ_OWN_FILE, type ReadOwnFileReply, type ReadOwnFileRequest } from '../shared/messages.ts';
import { highlightCode } from './code.ts';
import { type DiagramTheme, renderDiagrams } from './diagrams.ts';
import { addHeadingIds, headingForHash } from './headings.ts';
import { fillOutline, markCurrentHeading } from './outline.ts';
import { sanitize } from './sanitize.ts';
import { addTaskBoxes } from './tasks.ts';

const RELOAD_INTERVAL_MS = 2000;
const OUTLINE_HIDDEN_KEY = 'outlineHidden';
/** The types Chrome shows as plain text. Anything else is not a markdown file to render. */
const TEXT_TYPES = /^text\/(plain|markdown|x-markdown)$/;

/** Set on <html>: the stylesheet hides Chrome's plain-text view unless RAW is there. */
const RAW = 'mf-raw';
const READY = 'mf-ready';
const NO_OUTLINE = 'mf-no-outline';

interface Page {
  article: HTMLElement;
  outline: HTMLElement;
}

const markdown = new MarkdownIt({ html: true, linkify: true });
const root = document.documentElement;
const darkScheme = matchMedia('(prefers-color-scheme: dark)');
let shownText: string | null = null;
let shownTheme: DiagramTheme | null = null;
let rendering = false;

async function readOwnFile(): Promise<string> {
  const request: ReadOwnFileRequest = { type: READ_OWN_FILE };
  const reply: ReadOwnFileReply | undefined = await chrome.runtime.sendMessage(request);
  if (!reply) throw new Error('No reply from the extension');
  if ('error' in reply) throw new Error(reply.error);
  return reply.text;
}

function fileName(): string {
  return decodeURIComponent(location.pathname.split('/').pop() ?? '');
}

function diagramTheme(): DiagramTheme {
  return darkScheme.matches ? 'dark' : 'default';
}

async function show(page: Page, text: string): Promise<void> {
  const theme = diagramTheme();
  const content = sanitize(markdown.render(text));
  addHeadingIds(content);
  addTaskBoxes(content);
  highlightCode(content);
  await renderDiagrams(content, theme);
  page.article.replaceChildren(content);
  shownText = text;
  shownTheme = theme;
  document.title = page.article.querySelector('h1')?.textContent || fileName();
  fillOutline(page.outline, page.article);
}

function buildPage(): Page {
  const toggle = create('button', 'mf-outline-toggle', '☰');
  toggle.title = 'Show or hide the outline';
  toggle.addEventListener('click', () => {
    const hidden = root.classList.toggle(NO_OUTLINE);
    void chrome.storage.local.set({ [OUTLINE_HIDDEN_KEY]: hidden });
  });
  const outline = create('nav', 'mf-outline');
  const article = create('article', 'mf-article markdown-body');
  document.body.replaceChildren(toggle, outline, create('main', 'mf-main', article));
  document.addEventListener('scroll', () => markCurrentHeading(outline), { passive: true });
  return { article, outline };
}

async function reloadIfChanged(page: Page): Promise<void> {
  if (document.hidden || rendering) return;
  rendering = true;
  try {
    const text = await readOwnFile();
    if (text !== shownText || diagramTheme() !== shownTheme) await show(page, text);
  } catch {
    // The file may be mid-save or gone. Keep what is on screen.
  } finally {
    rendering = false;
  }
}

async function start(): Promise<void> {
  if (!TEXT_TYPES.test(document.contentType)) {
    root.classList.add(RAW);
    return;
  }
  try {
    const [text, stored] = await Promise.all([readOwnFile(), chrome.storage.local.get(OUTLINE_HIDDEN_KEY)]);
    root.classList.toggle(NO_OUTLINE, stored[OUTLINE_HIDDEN_KEY] === true);
    const page = buildPage();
    await show(page, text);
    root.classList.add(READY);
    setInterval(() => void reloadIfChanged(page), RELOAD_INTERVAL_MS);
    // The page's colours follow a system theme change on their own; the diagrams are drawn again.
    darkScheme.addEventListener('change', () => void reloadIfChanged(page));
    headingForHash(location.hash)?.scrollIntoView();
  } catch (error) {
    console.error('Markfold could not render this file', error);
    root.classList.add(RAW);
  }
}

void start();
