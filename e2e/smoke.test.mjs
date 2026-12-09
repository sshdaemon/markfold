// Loads the built extension into Chromium and drives the settings page, the popup
// and the viewer against a copy of the fixture docs.
//
// Uses the Chromium that playwright-core expects (`npx playwright-core install chromium`),
// or the binary named in CHROMIUM_PATH.
import assert from 'node:assert/strict';
import { appendFile, chmod, cp, mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { chromium } from 'playwright-core';

const EXTENSION = join(import.meta.dirname, '..', 'dist');
const FIXTURES = join(import.meta.dirname, 'fixtures', 'docs');

let context;
let page;
let base;
let docs;
let moreDocs;
let extensionUrl;
let profile;

/** Waits for the popup's status line to read one of these, and says what it read if it never does. */
async function popupStatus(...texts) {
  const isOneOf = (wanted) => wanted.includes(document.getElementById('status').textContent);
  try {
    await page.waitForFunction(isOneOf, texts, { timeout: 15000 });
  } catch {
    assert.equal(await page.textContent('#status'), texts.join(' or '));
  }
}

// For a folder without read permission Chrome either leaves the request pending,
// which the read timeout turns into a skipped folder, or answers with an empty
// listing. Which one is not predictable, so the tests below accept both.

const rendered = () => page.waitForFunction(() => /mf-(ready|raw)/.test(document.documentElement.className));

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'markfold-profile-'));
  base = await realpath(await mkdtemp(join(tmpdir(), 'markfold-docs-')));
  docs = join(base, 'docs');
  moreDocs = join(base, 'more-docs');
  await cp(FIXTURES, docs, { recursive: true });
  await mkdir(join(moreDocs, 'inner'), { recursive: true });
  await writeFile(join(moreDocs, 'extra.md'), '# Extra\n');
  context = await chromium.launchPersistentContext(profile, {
    ...(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {}),
    headless: false,
    viewport: { width: 1280, height: 800 },
    // An extension loaded from the command line gets file access without the toggle.
    args: ['--headless=new', `--disable-extensions-except=${EXTENSION}`, `--load-extension=${EXTENSION}`],
  });
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  extensionUrl = new URL('/', worker.url()).href;
  page = await context.newPage();
});

after(async () => {
  await context?.close();
  await rm(profile, { recursive: true, force: true });
  await rm(base, { recursive: true, force: true });
});

test('the popup asks for a folder until one is set', async () => {
  await page.goto(`${extensionUrl}popup.html`);
  await page.waitForSelector('#notice:not([hidden])');
  assert.match(await page.textContent('#notice'), /Add a folder to search/);
});

const statusStarts = (text) =>
  page.waitForFunction((start) => document.getElementById('status').textContent.startsWith(start), text);

const folderRows = () => page.locator('#folders li').allInnerTexts();

test('the settings page adds a typed folder once it has been read', async () => {
  await page.goto(`${extensionUrl}options.html`);
  assert.deepEqual(await folderRows(), ['No folders yet.']);
  await page.fill('#path', `${docs}/`);
  await page.click('#add');
  await statusStarts('Added');
  assert.equal(await page.textContent('#status'), `Added ${docs}: 3 docs.`);
  assert.equal(await page.inputValue('#path'), '');
  assert.equal(await page.textContent('#folders li .path'), docs);
  assert.equal(await page.textContent('#folders li .count'), '3 docs');
});

test('the settings page refuses a folder it cannot read, a repeat and an overlap', async () => {
  await page.fill('#path', `${base}/no-such-folder`);
  await page.click('#add');
  await statusStarts("Can't read");
  await page.fill('#path', docs);
  await page.press('#path', 'Enter');
  await statusStarts(`${docs} is already in the list`);
  await page.fill('#path', join(docs, 'notes'));
  await page.click('#add');
  await statusStarts(`${docs}/notes overlaps ${docs}`);
  await page.fill('#path', base);
  await page.click('#add');
  await statusStarts(`${base} overlaps ${docs}`);
  assert.equal(await page.locator('#folders li').count(), 1);
  await page.fill('#path', '   ');
  await page.click('#add');
  assert.equal(await page.locator('#folders li button').isEnabled(), true);
});

test('the popup lists docs, searches text and opens a hit in a tab', async () => {
  await page.goto(`${extensionUrl}popup.html`);
  await popupStatus('3 docs');
  await page.fill('#query', 'zebra');
  assert.equal(await page.textContent('#status'), '1 of 3 docs');
  assert.equal(await page.textContent('#results li .name'), 'guide.design.md');
  assert.equal(await page.textContent('#results li .badge'), 'design');
  assert.equal(await page.textContent('#results li .snippet mark'), 'zebra');
  await page.fill('#query', 'nothing-matches-this');
  assert.equal(await page.textContent('#notice'), 'No docs match.');
  await page.fill('#query', 'other.md');
  const [tab] = await Promise.all([context.waitForEvent('page'), page.keyboard.press('Enter').catch(() => {})]);
  assert.equal(tab.url(), `file://${docs}/notes/other.md`);
  await tab.close();
  page = await context.newPage();
});

test('the viewer renders a markdown file in place', async () => {
  await page.goto(`file://${docs}/guide.design.md`);
  await rendered();
  const seen = await page.evaluate(() => ({
    state: document.documentElement.className,
    title: document.title,
    heading: document.querySelector('article h1')?.textContent,
    tasks: [...document.querySelectorAll('.mf-task input')].map((box) => box.checked),
    table: document.querySelectorAll('article table').length,
    highlighted: document.querySelectorAll('article code.hljs').length,
    autoLink: document.querySelectorAll('article a[href="https://example.com"]').length,
    outline: [...document.querySelectorAll('.mf-outline a')].map((link) => link.textContent),
  }));
  assert.deepEqual(seen, {
    state: 'mf-ready',
    title: 'Guide – “quoted” ✓',
    heading: 'Guide – “quoted” ✓',
    tasks: [false, true],
    table: 1,
    highlighted: 1,
    autoLink: 1,
    outline: ['Guide – “quoted” ✓', 'Diagrams', 'Last part'],
  });
});

test('the viewer draws diagrams and reports a broken one without losing its source', async () => {
  const seen = await page.evaluate(() => ({
    diagrams: document.querySelectorAll('.mf-diagram svg').length,
    error: document.querySelector('.mf-diagram-error')?.textContent.slice(0, 26),
    sourceKept: document.querySelector('.mf-diagram-error + pre')?.textContent.includes('a[[[ broken'),
    leftovers: document.querySelectorAll('body > :not(.mf-outline-toggle, .mf-outline, .mf-main)').length,
  }));
  assert.deepEqual(seen, { diagrams: 1, error: 'Diagram error: Parse error', sourceKept: true, leftovers: 0 });
});

test('nothing in embedded HTML runs', async () => {
  await page.click('article details summary');
  await page.click('article details b');
  // Script addresses the browser accepts but a plain prefix check misses.
  // Diagrams are left out of the count below: mermaid puts its own <style> in each drawing.
  for (const id of ['tab-link', 'control-link', 'animated-link']) {
    await page.locator(`article #${id}`).click({ force: true });
  }
  await page.waitForTimeout(300);
  const seen = await page.evaluate(() => ({
    title: document.title,
    url: location.href.includes('javascript'),
    unsafe: document.querySelectorAll('article :is(script, style, animate, [onerror], [onclick], [href*="script:"]):not(.mf-diagram *)').length,
    image: document.querySelectorAll('article img').length,
    articleShown: document.querySelector('article').getBoundingClientRect().height > 0,
  }));
  assert.deepEqual(seen, { title: 'Guide – “quoted” ✓', url: false, unsafe: 0, image: 1, articleShown: true });
});

test('a diagram opens full screen and closes with Escape', async () => {
  await page.click('.mf-diagram');
  assert.equal(await page.locator('.mf-zoom svg').count(), 1);
  const before = await page.locator('.mf-zoom svg').evaluate((svg) => svg.style.transform);
  await page.mouse.move(640, 400);
  await page.mouse.wheel(0, -300);
  const zoomed = await page.locator('.mf-zoom svg').evaluate((svg) => svg.style.transform);
  assert.notEqual(zoomed, before);
  await page.keyboard.press('Escape');
  assert.equal(await page.locator('.mf-zoom').count(), 0);
});

test('diagrams are drawn again when the system theme changes', async () => {
  const nodeFill = () => page.evaluate(() => getComputedStyle(document.querySelector('.mf-diagram .node rect')).fill);
  const light = await nodeFill();
  // Shorter than the reload check, so only the theme listener can pass it.
  const soon = { timeout: 1000 };
  await page.click('.mf-diagram');
  await page.emulateMedia({ colorScheme: 'dark' });
  await page.waitForFunction((was) => getComputedStyle(document.querySelector('.mf-diagram .node rect')).fill !== was, light, soon);
  assert.equal(await page.locator('.mf-zoom').count(), 0);
  await page.emulateMedia({ colorScheme: 'light' });
  await page.waitForFunction((was) => getComputedStyle(document.querySelector('.mf-diagram .node rect')).fill === was, light, soon);
});

test('the outline can be hidden and stays hidden on the next page', async () => {
  await page.click('.mf-outline-toggle');
  assert.equal(await page.locator('.mf-outline').isVisible(), false);
  await page.reload();
  await rendered();
  assert.equal(await page.locator('.mf-outline').isVisible(), false);
  await page.click('.mf-outline-toggle');
  assert.equal(await page.locator('.mf-outline').isVisible(), true);
});

test('the page follows the file when it changes on disk', async () => {
  await appendFile(join(docs, 'guide.design.md'), '\n## Added later\n');
  await page.waitForSelector('#added-later', { timeout: 8000 });
  assert.equal(await page.locator('.mf-outline a').last().textContent(), 'Added later');
});

test('a relative link opens the other doc rendered, at its anchor, and Back returns', async () => {
  await page.click('article a[href^="notes/other.md"]');
  await rendered();
  assert.equal(page.url(), `file://${docs}/notes/other.md#second-part`);
  assert.equal(await page.textContent('article h1'), 'Other');
  await page.goBack();
  await rendered();
  assert.equal(page.url(), `file://${docs}/guide.design.md`);
});

test('a file with an upper-case extension is rendered too', async () => {
  await page.goto(`file://${docs}/notes/UPPER.MD`);
  await rendered();
  assert.equal(await page.textContent('article h1'), 'Upper case extension');
});

test('a fragment that is not valid percent-encoding does not break the page', async () => {
  await page.goto(`file://${docs}/notes/other.md#100%`);
  await rendered();
  assert.equal(await page.evaluate(() => document.documentElement.className), 'mf-ready');
});

test('the popup picks up changed, new and deleted docs next to a folder it cannot read', async () => {
  await writeFile(join(docs, 'notes', 'other.md'), '# Other\n\nnow mentions a giraffe\n');
  await writeFile(join(docs, 'fresh.md'), '# Fresh\n');
  await rm(join(docs, 'notes', 'UPPER.MD'));
  await mkdir(join(docs, 'locked'));
  await chmod(join(docs, 'locked'), 0o000);
  try {
    await page.goto(`${extensionUrl}popup.html`);
    await popupStatus('3 docs · 1 unreadable', '3 docs');
    const names = await page.locator('#results li .name').allTextContents();
    assert.deepEqual(names.sort(), ['fresh.md', 'guide.design.md', 'other.md']);
    await page.fill('#query', 'giraffe');
    assert.equal(await page.textContent('#results li .name'), 'other.md');
  } finally {
    await chmod(join(docs, 'locked'), 0o755);
  }
});

test('the selection stays on the same doc when a refresh changes the list', async () => {
  await page.goto(`${extensionUrl}popup.html`);
  await popupStatus('3 docs');
  await writeFile(join(docs, 'newest.md'), '# Newest\n');
  await page.reload();
  await page.waitForSelector('#results li');
  await page.keyboard.press('ArrowDown');
  const selected = await page.textContent('#results li.active .name');
  await popupStatus('4 docs');
  assert.equal(await page.textContent('#results li.active .name'), selected);
  // Modified times have one-second resolution, so where the new doc lands among the recent ones is not fixed.
  assert.ok((await page.locator('#results li .name').allTextContents()).includes('newest.md'));
});

test('the folder chooser walks folders and adds the chosen one', async () => {
  await page.goto(`${extensionUrl}options.html`);
  await page.click('#browse');
  await page.waitForFunction((path) => document.getElementById('browser-path').textContent === path, base);
  // The path shows at once; the listing follows.
  await page.waitForSelector('#browser-list button');
  const names = await page.locator('#browser-list button').allTextContents();
  assert.deepEqual(names, ['docs', 'more-docs']);
  await page.click('#browser-list button:text-is("more-docs")');
  await page.waitForFunction((path) => document.getElementById('browser-path').textContent === path, moreDocs);
  await page.click('#browser-list button:text-is("inner")');
  await page.waitForFunction(() => document.getElementById('browser-message').textContent === 'No folders in here.');
  await page.click('#browser-up');
  await page.waitForFunction((path) => document.getElementById('browser-path').textContent === path, moreDocs);
  await page.click('#browser-use');
  await statusStarts('Added');
  assert.equal(await page.textContent('#status'), `Added ${moreDocs}: 1 docs.`);
  assert.equal(await page.locator('#browser').evaluate((dialog) => dialog.open), false);
  assert.deepEqual(await page.locator('#folders li .path').allTextContents(), [docs, moreDocs]);
});

test('the folder chooser copes with a folder it cannot open and can be cancelled', async () => {
  await chmod(join(docs, 'locked'), 0o000);
  try {
    await page.click('#browse');
    await page.waitForFunction((path) => document.getElementById('browser-path').textContent === path, base);
    await page.click('#browser-list button:text-is("docs")');
    await page.waitForFunction((path) => document.getElementById('browser-path').textContent === path, docs);
    await page.click('#browser-list button:text-is("locked")');
    await page.waitForFunction(() => document.getElementById('browser-message').textContent !== '', null, {
      timeout: 10000,
    });
    const shown = [await page.textContent('#browser-path'), await page.textContent('#browser-message')];
    const refused = [docs, `Can't open ${docs}/locked.`];
    const seenAsEmpty = [`${docs}/locked`, 'No folders in here.'];
    assert.ok([refused, seenAsEmpty].some((state) => state.join() === shown.join()), shown.join());
    await page.click('#browser-cancel');
    assert.equal(await page.locator('#folders li').count(), 2);
  } finally {
    await chmod(join(docs, 'locked'), 0o755);
  }
});

test('the popup searches every folder and says which one a doc is from', async () => {
  await page.goto(`${extensionUrl}popup.html`);
  await popupStatus('5 docs');
  await page.fill('#query', 'extra');
  assert.equal(await page.textContent('#results li .name'), 'extra.md');
  assert.equal(await page.textContent('#results li .dir'), 'more-docs · Extra');
  await page.fill('#query', 'other.md');
  assert.equal(await page.textContent('#results li .dir'), 'docs/notes · Other');
});

test('a folder that disappeared is reported while the others are still searched', async () => {
  await rm(moreDocs, { recursive: true });
  await page.reload();
  await popupStatus("5 docs · can't read more-docs");
  await page.fill('#query', 'giraffe');
  assert.equal(await page.textContent('#results li .name'), 'other.md');
});

test('removing a folder in settings takes its docs out of the search', async () => {
  await page.goto(`${extensionUrl}options.html`);
  await page.click('#folders li:has(.path:text-is("' + moreDocs + '")) button');
  await statusStarts('Removed');
  assert.deepEqual(await page.locator('#folders li .path').allTextContents(), [docs]);
  await page.click('#rebuild');
  await statusStarts('Indexed');
  assert.equal(await page.textContent('#status'), 'Indexed 4 docs in 1 folders.');
  await page.goto(`${extensionUrl}popup.html`);
  await popupStatus('4 docs');
  await page.fill('#query', 'newest');
  assert.equal(await page.textContent('#results li .dir'), 'Newest');
});

test('adding the same folder twice at once lists it once', async () => {
  await page.goto(`${extensionUrl}options.html`);
  await page.click('#folders li button');
  await statusStarts('Removed');
  await page.fill('#path', docs);
  await page.evaluate(() => {
    document.getElementById('add').click();
    document.getElementById('add').click();
  });
  await statusStarts('Added');
  assert.deepEqual(await page.locator('#folders li .path').allTextContents(), [docs]);
});

test('rebuilding keeps the docs of a folder that cannot be read at that moment', async () => {
  await rm(join(base, 'gone'), { recursive: true, force: true });
  await mkdir(join(base, 'gone'));
  await writeFile(join(base, 'gone', 'kept.md'), '# Kept\n');
  await page.fill('#path', join(base, 'gone'));
  await page.click('#add');
  await statusStarts('Added');
  await rm(join(base, 'gone'), { recursive: true });
  await page.click('#rebuild');
  await statusStarts('Indexed');
  assert.equal(await page.textContent('#status'), `Indexed 4 docs in 1 folders. Can't read ${base}/gone.`);
  assert.deepEqual(await page.locator('#folders li .count').allTextContents(), ['4 docs', '1 docs']);
  await page.click('#folders li:nth-child(2) button');
  await statusStarts('Removed');
});

test('the chooser offers nothing to use when its start folder cannot be opened', async () => {
  await page.evaluate((missing) => chrome.storage.local.set({ roots: [missing] }), join(base, 'nowhere', 'deep', 'docs'));
  await page.reload();
  await page.click('#browse');
  const cannotOpen = (path) =>
    page.waitForFunction((text) => document.getElementById('browser-message').textContent === text, `Can't open ${path}.`);
  await cannotOpen(join(base, 'nowhere', 'deep'));
  assert.equal(await page.textContent('#browser-path'), join(base, 'nowhere', 'deep'));
  assert.equal(await page.locator('#browser-use').isDisabled(), true);
  // Up climbs through folders that are missing until one opens.
  await page.click('#browser-up');
  await cannotOpen(join(base, 'nowhere'));
  assert.equal(await page.locator('#browser-use').isDisabled(), true);
  await page.click('#browser-up');
  await page.waitForFunction((path) => document.getElementById('browser-path').textContent === path, base);
  await page.waitForSelector('#browser-list button');
  assert.equal(await page.locator('#browser-use').isDisabled(), false);
  await page.click('#browser-cancel');
});

test('a single folder stored by an earlier version is still searched', async () => {
  await page.evaluate(async (root) => {
    await chrome.storage.local.remove('roots');
    await chrome.storage.local.set({ root });
  }, docs);
  await page.reload();
  assert.deepEqual(await page.locator('#folders li .path').allTextContents(), [docs]);
  await page.goto(`${extensionUrl}popup.html`);
  await popupStatus('4 docs');
});
