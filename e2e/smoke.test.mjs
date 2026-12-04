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
let docs;
let extensionUrl;
let profile;

const rendered = () => page.waitForFunction(() => /mf-(ready|raw)/.test(document.documentElement.className));

before(async () => {
  profile = await mkdtemp(join(tmpdir(), 'markfold-profile-'));
  docs = await realpath(await mkdtemp(join(tmpdir(), 'markfold-docs-')));
  await cp(FIXTURES, docs, { recursive: true });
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
  await rm(docs, { recursive: true, force: true });
});

test('the popup asks for a folder until one is set', async () => {
  await page.goto(`${extensionUrl}popup.html`);
  await page.waitForSelector('#notice:not([hidden])');
  assert.match(await page.textContent('#notice'), /Choose the folder to search/);
});

test('the settings page saves the folder and indexes it', async () => {
  await page.goto(`${extensionUrl}options.html`);
  await page.fill('#root', `${docs}/`);
  await page.click('#save');
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Indexed'));
  assert.equal(await page.textContent('#status'), `Indexed 3 docs in ${docs}.`);
  assert.equal(await page.inputValue('#root'), docs);
});

test('the settings page says so when the folder cannot be read', async () => {
  await page.fill('#root', `${docs}/no-such-folder`);
  await page.click('#save');
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith("Can't read"));
  await page.fill('#root', docs);
  await page.click('#save');
  await page.waitForFunction(() => document.getElementById('status').textContent.startsWith('Indexed'));
});

test('the popup lists docs, searches text and opens a hit in a tab', async () => {
  await page.goto(`${extensionUrl}popup.html`);
  await page.waitForFunction(() => document.getElementById('status').textContent === '3 docs');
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

test('the popup picks up changed, new and deleted docs and skips a folder it cannot read', async () => {
  await writeFile(join(docs, 'notes', 'other.md'), '# Other\n\nnow mentions a giraffe\n');
  await writeFile(join(docs, 'fresh.md'), '# Fresh\n');
  await rm(join(docs, 'notes', 'UPPER.MD'));
  await mkdir(join(docs, 'locked'));
  await chmod(join(docs, 'locked'), 0o000);
  try {
    await page.goto(`${extensionUrl}popup.html`);
    await page.waitForFunction(() => document.getElementById('status').textContent === '3 docs · 1 unreadable', null, {
      timeout: 15000,
    });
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
  await page.waitForFunction(() => document.getElementById('status').textContent === '3 docs');
  await writeFile(join(docs, 'newest.md'), '# Newest\n');
  await page.reload();
  await page.waitForSelector('#results li');
  await page.keyboard.press('ArrowDown');
  const selected = await page.textContent('#results li.active .name');
  await page.waitForFunction(() => document.getElementById('status').textContent === '4 docs');
  assert.equal(await page.textContent('#results li.active .name'), selected);
  assert.equal(await page.textContent('#results li .name'), 'newest.md');
});
