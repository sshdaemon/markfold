import assert from 'node:assert/strict';
import { test } from 'node:test';
import { findMarkdownFiles, parseListing } from '../src/shared/listing.ts';

function row(name: string, isFolder: boolean, size = 0, modified = 0): string {
  const args = [name, encodeURIComponent(name), isFolder ? 1 : 0, size, `${size} B`, modified, 'some date'];
  return `<script>addRow(${args.map((arg) => JSON.stringify(arg)).join(',')});</script>`;
}

function listing(...rows: string[]): string {
  return `<html><script>start("/docs/");</script>\n${rows.join('\n')}\n</html>`;
}

function reader(pages: Record<string, string>): (url: string) => Promise<string> {
  return async (url) => {
    const page = pages[url];
    if (page === undefined) throw new Error(`unexpected read of ${url}`);
    return page;
  };
}

test('parseListing reads name, address, kind, size and modified time of each row', () => {
  const rows = parseListing(listing(row('my notes.md', false, 120, 1700000000), row('sub', true)));
  assert.deepEqual(rows, [
    { name: 'my notes.md', href: 'my%20notes.md', isFolder: false, size: 120, modified: 1700000000 },
    { name: 'sub', href: 'sub', isFolder: true, size: 0, modified: 0 },
  ]);
});

test('parseListing returns nothing for a page that is not a folder listing', () => {
  assert.deepEqual(parseListing('<html><body>hello</body></html>'), []);
});

test('findMarkdownFiles walks folders and keeps only markdown files', async () => {
  const { files } = await findMarkdownFiles(
    'file:///docs/',
    reader({
      'file:///docs/': listing(row('top.md', false, 5, 10), row('image.png', false), row('a b', true)),
      'file:///docs/a%20b/': listing(row('deep.MARKDOWN', false, 7, 20), row('data.sql', false)),
    }),
  );
  assert.deepEqual(files, [
    { path: 'top.md', url: 'file:///docs/top.md', size: 5, modified: 10 },
    { path: 'a b/deep.MARKDOWN', url: 'file:///docs/a%20b/deep.MARKDOWN', size: 7, modified: 20 },
  ]);
});

test('findMarkdownFiles skips hidden entries and node_modules without reading them', async () => {
  const { files } = await findMarkdownFiles(
    'file:///docs/',
    reader({
      'file:///docs/': listing(row('.git', true), row('node_modules', true), row('.hidden.md', false), row('ok.md', false)),
    }),
  );
  assert.deepEqual(
    files.map((file) => file.path),
    ['ok.md'],
  );
});

test('findMarkdownFiles stops at eight levels of folders', async () => {
  const pages: Record<string, string> = {};
  let url = 'file:///docs/';
  for (let depth = 0; depth < 8; depth += 1) {
    pages[url] = listing(row(`level${depth}.md`, false), row('next', true));
    url += 'next/';
  }
  const { files } = await findMarkdownFiles('file:///docs/', reader(pages));
  assert.equal(files.length, 8);
  assert.equal(files.at(-1)?.path, `${'next/'.repeat(7)}level7.md`);
});

test('findMarkdownFiles skips a folder it cannot read, counts it and keeps the rest', async () => {
  const scan = await findMarkdownFiles(
    'file:///docs/',
    reader({
      'file:///docs/': listing(row('locked', true), row('open', true), row('top.md', false)),
      'file:///docs/open/': listing(row('inner.md', false)),
    }),
  );
  assert.deepEqual(
    scan.files.map((file) => file.path),
    ['top.md', 'open/inner.md'],
  );
  assert.equal(scan.skippedFolders, 1);
});

test('findMarkdownFiles fails when the folder itself cannot be read', async () => {
  await assert.rejects(findMarkdownFiles('file:///docs/', reader({})), /unexpected read/);
});
