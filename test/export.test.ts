import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildPage } from '../src/export/page.ts';
import { cleanHtml, formatHeadings, listHeadings, pickSections, renderMarkdown } from '../src/export/render.ts';

const DOC = `---
owner: someone
---
# Notes design

Intro with [the PRD](notes.prd.md) and [a site](https://example.com).

## 1. Data model

Tables.

### Queries

\`\`\`sql
select 1;
\`\`\`

## 2. Rollout

\`\`\`mermaid
flowchart TB
  a --> b
\`\`\`

# Not a heading inside a fence? No, a real second title

## 3. Open
`;

const options = { baseDir: '/nowhere', fallbackTitle: 'file' };

test('headings carry the lines of their section, ending at the next heading of the same or higher level', () => {
  const [, data, queries] = listHeadings(DOC);
  assert.deepEqual([data?.text, data?.slug, queries?.level], ['1. Data model', '1-data-model', 3]);
  const body = renderMarkdown(DOC, { ...options, sections: ['1. Data model'] }).body;
  assert.ok(body.startsWith('<h2 id="1-data-model">1. Data model</h2>'));
  assert.ok(body.includes('select 1;'));
  assert.ok(!body.includes('2. Rollout') && !body.includes('Intro with'));
});

test('sections match by text, anchor or a unique part, and come out in doc order once', () => {
  const picked = pickSections(listHeadings(DOC), ['rollout', '1-data-model', 'Queries', 'ROLLOUT']);
  assert.deepEqual(
    picked.map((heading) => heading.text),
    ['1. Data model', '2. Rollout'],
  );
  const body = renderMarkdown(DOC, { ...options, sections: ['rollout', '1-data-model', 'Queries'] }).body;
  assert.ok(body.indexOf('1. Data model') < body.indexOf('2. Rollout'));
  assert.equal(body.match(/>Queries</g)?.length, 1);
});

test('an unknown or ambiguous section fails and lists the headings', () => {
  const headings = listHeadings(DOC);
  assert.throws(() => pickSections(headings, ['missing']), /No single heading matches "missing"[\s\S]*1\. Data model/);
  assert.throws(() => pickSections(headings, ['a']), /No single heading/);
});

test('a heading text the doc repeats must be named by its anchor, which the heading list shows', () => {
  const doc = '# T\n\n## A\n\n### Open questions\n\nqa\n\n### Notes\n\nna\n\n## B\n\n### Open questions\n\nqb\n\n### Notes\n\nnb\n';
  const headings = listHeadings(doc);
  assert.throws(() => pickSections(headings, ['Open questions']), /No single heading/);
  assert.throws(() => pickSections(headings, ['notes']), /No single heading/);
  assert.match(formatHeadings(headings), /Open questions {2}\(#open-questions\)\n {4}Notes {2}\(#notes\)\n {2}B\n {4}Open questions {2}\(#open-questions-1\)/);
  const last = renderMarkdown(doc, { ...options, sections: ['#open-questions-1'] });
  assert.ok(last.body.includes('qb') && !last.body.includes('qa'));
  assert.deepEqual([last.excerpt, last.excerptAnchors], [['Open questions'], ['open-questions-1']]);
  const first = renderMarkdown(doc, { ...options, sections: ['#notes'] });
  assert.ok(first.body.includes('na') && !first.body.includes('nb'));
});

test('the title becomes the page title, local links become text and web links stay', () => {
  const rendered = renderMarkdown(DOC, options);
  assert.equal(rendered.title, 'Notes design');
  assert.ok(!rendered.body.includes('<h1 id="notes-design"'));
  assert.ok(rendered.body.includes('with the PRD and'));
  assert.ok(rendered.body.includes('<a href="https://example.com">a site</a>'));
  assert.deepEqual(rendered.droppedLinks, ['notes.prd.md']);
  assert.ok(!rendered.body.includes('owner: someone'));
});

test('diagrams are left for the browser to draw and code keeps its language', () => {
  const rendered = renderMarkdown(DOC, options);
  assert.equal(rendered.diagrams, 1);
  assert.ok(rendered.body.includes('<pre class="mermaid">flowchart TB\n  a --&gt; b\n</pre>'));
  assert.ok(rendered.body.includes('<code class="language-sql">select 1;'));
  assert.deepEqual(
    rendered.sections.map((section) => `${section.level} ${section.id}`),
    ['2 1-data-model', '3 queries', '2 2-rollout', '2 3-open'],
  );
});

test('embedded HTML keeps bare safe tags and loses comments, attributes and scripts', () => {
  assert.equal(cleanHtml('a<br/>b<!-- private note -->'), 'a<br/>b');
  assert.equal(cleanHtml('<details><summary>More</summary>'), '<details><summary>More</summary>');
  assert.equal(cleanHtml('<script>alert(1)</script>'), '&lt;script&gt;alert(1)&lt;/script&gt;');
  assert.equal(cleanHtml('<b onclick="x()">hi</b>'), '&lt;b onclick="x()"&gt;hi</b>');
  assert.equal(cleanHtml('a&nbsp;b & c'), 'a&nbsp;b &amp; c');
});

test('local images become files next to the page, once each, and the rest are replaced by their alt text', () => {
  const dir = mkdtempSync(join(tmpdir(), 'markfold-export-'));
  writeFileSync(join(dir, 'my shot.png'), Buffer.from([137, 80, 78, 71]));
  const doc = '# T\n\n![shot](my%20shot.png) ![again](my%20shot.png) ![gone](missing.png) ![web](https://x.test/a.png)';
  const rendered = renderMarkdown(doc, { baseDir: dir, fallbackTitle: 'f', keepImages: true });
  assert.deepEqual(rendered.images, [{ as: 'images/1-my-shot.png', path: join(dir, 'my shot.png'), bytes: 4 }]);
  assert.equal(rendered.body.match(/src="images\/1-my-shot\.png"/g)?.length, 2);
  assert.ok(rendered.body.includes('[gone]') && rendered.body.includes('[web]'));
  assert.deepEqual(rendered.droppedImages, ['missing.png', 'https://x.test/a.png']);
  const withoutFiles = renderMarkdown(doc, { baseDir: dir, fallbackTitle: 'f' });
  assert.deepEqual(withoutFiles.images, []);
  assert.ok(withoutFiles.body.includes('[shot]'));
});

test('headings keep the anchors the doc gives them, and links to headings the page lacks become text', () => {
  const doc = '# Overview\n\n## Overview\n\nSee [rollout](#rollout) and [here](#overview-1).\n\n## Rollout\n\nNow.\n';
  const whole = renderMarkdown(doc, options);
  assert.ok(whole.body.includes('<h2 id="overview-1">Overview</h2>'));
  assert.ok(whole.body.includes('<a href="#rollout">rollout</a>') && whole.body.includes('<a href="#overview-1">here</a>'));
  const part = renderMarkdown(doc, { ...options, sections: ['overview-1'] });
  assert.ok(part.body.includes('See rollout and <a href="#overview-1">here</a>'));
  assert.deepEqual(part.droppedLinks, ['#rollout']);
});

test('the page loads libraries only when the doc needs them and escapes the title', () => {
  const plain = renderMarkdown('# A <b>&</b> B\n\nText.', options);
  const page = buildPage(plain, { mermaidVersion: '1', highlightVersion: '2', date: 'today' });
  assert.ok(page.startsWith('<!DOCTYPE html>'));
  assert.ok(page.includes('<title>A &amp; B</title>'));
  assert.ok(!page.includes('mermaid@1') && !page.includes('highlight.js/2'));
  const full = buildPage(renderMarkdown(DOC, { ...options, sections: ['rollout', 'Queries'] }), {
    mermaidVersion: '1',
    highlightVersion: '2',
    date: 'today',
  });
  assert.ok(full.includes('mermaid@1/dist/mermaid.min.js') && full.includes('highlight.js/2/highlight.min.js'));
  assert.ok(full.includes('Excerpt: Queries, 2. Rollout'));
});

test('the contents panel starts at the title and lists second- and third-level headings', () => {
  const pageOptions = { mermaidVersion: '1', highlightVersion: '2', date: 'today' };
  const doc = renderMarkdown('# T\n\n## Page top\n\n### Deep\n\n#### Deeper\n', options);
  const page = buildPage(doc, pageOptions);
  assert.ok(
    page.includes(
      '<nav class="toc" aria-label="Contents"><a class="top" href="#">T</a><a class="level-2" href="#page-top">Page top</a><a class="level-3" href="#deep">Deep</a></nav>',
    ),
  );
  assert.equal(page.match(/id="page-top"/g)?.length, 1);
  assert.ok(!buildPage(renderMarkdown('# T\n\nText.\n', options), pageOptions).includes('class="toc"'));
});
