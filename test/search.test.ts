import assert from 'node:assert/strict';
import { test } from 'node:test';
import { prepare, search, tokenize } from '../src/shared/search.ts';
import type { IndexedDoc } from '../src/shared/types.ts';

function doc(path: string, overrides: Partial<IndexedDoc> = {}): IndexedDoc {
  return { path, url: `file:///docs/${path}`, size: 1, modified: 0, title: '', headings: '', text: '', ...overrides };
}

function paths(docs: IndexedDoc[], query: string, limit = 50): string[] {
  return search(prepare(docs), query, limit).hits.map((hit) => hit.doc.path);
}

test('tokenize lowercases and splits on any whitespace', () => {
  assert.deepEqual(tokenize('  Hello\tWORLD  '), ['hello', 'world']);
});

test('prepare splits the path and reads the kind from the file name', () => {
  const [nested, top] = prepare([doc('login/login-flow.plan.md'), doc('README.md')]);
  assert.deepEqual([nested?.name, nested?.dir, nested?.kind], ['login-flow.plan.md', 'login', 'plan']);
  assert.deepEqual([top?.name, top?.dir, top?.kind], ['README.md', '', '']);
});

test('prepare marks only docs under the archive folder as archived', () => {
  const flags = prepare([doc('archive/a.md'), doc('archive/x/b.md'), doc('archived-ideas/c.md'), doc('d.md')]).map(
    (prepared) => prepared.archived,
  );
  assert.deepEqual(flags, [true, true, false, false]);
});

test('every word has to match somewhere in the doc', () => {
  const docs = [doc('a/login.md', { text: 'uses a token' }), doc('a/logout.md', { text: 'no such word' })];
  assert.deepEqual(paths(docs, 'login token'), ['a/login.md']);
  assert.deepEqual(paths(docs, 'login missing'), []);
});

test('matching ignores case', () => {
  assert.deepEqual(paths([doc('a.md', { title: 'Data Model' })], 'MODEL'), ['a.md']);
});

test('a match ranks by where it was found: name, folder, title, headings, text', () => {
  const docs = [
    doc('e/in-text.md', { text: 'about notes' }),
    doc('d/in-headings.md', { headings: 'Intro\nNotes' }),
    doc('c/in-title.md', { title: 'Notes' }),
    doc('notes/in-folder.md'),
    doc('a/notes.md'),
  ];
  assert.deepEqual(paths(docs, 'notes'), [
    'a/notes.md',
    'notes/in-folder.md',
    'c/in-title.md',
    'd/in-headings.md',
    'e/in-text.md',
  ]);
});

test('an archived doc ranks below a live one with the same match, but above a weaker match', () => {
  const docs = [
    doc('x/weaker.md', { text: 'notes' }),
    doc('archive/x/notes.md', { modified: 9 }),
    doc('y/notes.md', { modified: 1 }),
  ];
  assert.deepEqual(paths(docs, 'notes'), ['y/notes.md', 'archive/x/notes.md', 'x/weaker.md']);
});

test('equal scores put the most recently changed doc first', () => {
  const docs = [doc('a/notes-old.md', { modified: 1 }), doc('b/notes-new.md', { modified: 2 })];
  assert.deepEqual(paths(docs, 'notes'), ['b/notes-new.md', 'a/notes-old.md']);
});

test('an empty query lists the most recently changed docs', () => {
  const docs = [doc('old.md', { modified: 1 }), doc('new.md', { modified: 3 }), doc('mid.md', { modified: 2 })];
  assert.deepEqual(paths(docs, '   '), ['new.md', 'mid.md', 'old.md']);
});

test('the limit cuts the hits but not the total', () => {
  const docs = [doc('a1.md'), doc('a2.md'), doc('a3.md')];
  const result = search(prepare(docs), 'a', 2);
  assert.equal(result.hits.length, 2);
  assert.equal(result.total, 3);
});

test('a word found only in the text gives the line it is on as the snippet', () => {
  const docs = [doc('a.md', { text: 'first line\n  the Needle is here  \nlast line' })];
  const [hit] = search(prepare(docs), 'needle', 10).hits;
  assert.equal(hit?.snippet, 'the Needle is here');
});

test('a word found in the name gives no snippet, even if the text has it too', () => {
  const docs = [doc('needle.md', { text: 'needle again' })];
  assert.equal(search(prepare(docs), 'needle', 10).hits[0]?.snippet, '');
});

test('a long line is cut around the match with ellipses', () => {
  const line = `${'a'.repeat(300)} needle ${'b'.repeat(300)}`;
  const snippet = search(prepare([doc('a.md', { text: line })]), 'needle', 10).hits[0]?.snippet ?? '';
  assert.ok(snippet.startsWith('…') && snippet.endsWith('…'), snippet);
  assert.ok(snippet.includes('needle'));
  assert.ok(snippet.length <= 152, String(snippet.length));
});

test('a folder label leads the shown folder and can be searched', () => {
  const docs = [...prepare([doc('a/one.md'), doc('top.md')], 'plans'), ...prepare([doc('a/two.md')], 'wiki')];
  assert.deepEqual(
    docs.map((prepared) => prepared.dir),
    ['plans/a', 'plans', 'wiki/a'],
  );
  assert.deepEqual(
    search(docs, 'wiki', 10).hits.map((hit) => hit.doc.path),
    ['a/two.md'],
  );
});

test('a folder labelled archive does not make its docs archived', () => {
  const [labelled, real] = [...prepare([doc('a.md')], 'archive'), ...prepare([doc('archive/b.md')], 'plans')];
  assert.deepEqual([labelled?.archived, real?.archived], [false, true]);
});
