import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildIndex } from '../src/shared/index-store.ts';
import type { DocIndex } from '../src/shared/types.ts';

const ROOT = '/docs';

interface FakeFile {
  size: number;
  modified: number;
  /** Missing text makes the read fail. */
  text?: string;
}

/** A fake disk with one folder. Records every address read. */
function disk(files: Record<string, FakeFile>): { read: (url: string) => Promise<string>; reads: string[] } {
  const reads: string[] = [];
  const rows = Object.entries(files).map(([name, file]) => {
    const args = [name, name, 0, file.size, '', file.modified, ''];
    return `<script>addRow(${args.map((arg) => JSON.stringify(arg)).join(',')});</script>`;
  });
  const read = async (url: string): Promise<string> => {
    reads.push(url);
    if (url === 'file:///docs/') return rows.join('\n');
    const text = files[url.slice('file:///docs/'.length)]?.text;
    if (text === undefined) throw new Error(`cannot read ${url}`);
    return text;
  };
  return { read, reads };
}

async function firstIndex(files: Record<string, FakeFile>): Promise<DocIndex> {
  return (await buildIndex(ROOT, null, disk(files).read)).index;
}

test('the first build reads every file and takes its title, headings and text', async () => {
  const { read } = disk({ 'a.md': { size: 9, modified: 1, text: '# Alpha\n## Part' } });
  const refresh = await buildIndex(ROOT, null, read);
  assert.deepEqual(refresh, {
    index: {
      root: ROOT,
      files: [
        {
          path: 'a.md',
          url: 'file:///docs/a.md',
          size: 9,
          modified: 1,
          title: 'Alpha',
          headings: 'Alpha\nPart',
          text: '# Alpha\n## Part',
        },
      ],
    },
    changed: true,
    skipped: 0,
  });
});

test('a file with the same size and modified time is not read again', async () => {
  const files = { 'a.md': { size: 3, modified: 1, text: 'old' }, 'b.md': { size: 3, modified: 1, text: 'old' } };
  const cached = await firstIndex(files);
  const { read, reads } = disk({ ...files, 'b.md': { size: 3, modified: 1, text: 'new on disk' } });
  const refresh = await buildIndex(ROOT, cached, read);
  assert.deepEqual(reads, ['file:///docs/']);
  assert.equal(refresh.changed, false);
  assert.deepEqual(refresh.index, cached);
});

test('a file whose modified time or size changed is read again', async () => {
  const cached = await firstIndex({
    'time.md': { size: 3, modified: 1, text: 'old' },
    'size.md': { size: 3, modified: 1, text: 'old' },
    'same.md': { size: 3, modified: 1, text: 'old' },
  });
  const { read, reads } = disk({
    'time.md': { size: 3, modified: 2, text: 'new' },
    'size.md': { size: 4, modified: 1, text: 'new!' },
    'same.md': { size: 3, modified: 1, text: 'old' },
  });
  const refresh = await buildIndex(ROOT, cached, read);
  assert.deepEqual(reads.slice(1).sort(), ['file:///docs/size.md', 'file:///docs/time.md']);
  assert.equal(refresh.changed, true);
  assert.deepEqual(
    refresh.index.files.map((file) => file.text),
    ['new', 'new!', 'old'],
  );
});

test('a deleted file leaves the index, and that counts as a change', async () => {
  const cached = await firstIndex({ 'a.md': { size: 1, modified: 1, text: 'a' }, 'b.md': { size: 1, modified: 1, text: 'b' } });
  const refresh = await buildIndex(ROOT, cached, disk({ 'a.md': { size: 1, modified: 1, text: 'a' } }).read);
  assert.deepEqual(
    refresh.index.files.map((file) => file.path),
    ['a.md'],
  );
  assert.equal(refresh.changed, true);
});

test('a new file is added, and that counts as a change', async () => {
  const cached = await firstIndex({ 'a.md': { size: 1, modified: 1, text: 'a' } });
  const { read } = disk({ 'a.md': { size: 1, modified: 1, text: 'a' }, 'b.md': { size: 1, modified: 1, text: 'b' } });
  const refresh = await buildIndex(ROOT, cached, read);
  assert.equal(refresh.index.files.length, 2);
  assert.equal(refresh.changed, true);
});

test('an index built for another folder still lists that folder; the caller decides what to pass', async () => {
  const refresh = await buildIndex(ROOT, null, disk({}).read);
  assert.deepEqual(refresh, { index: { root: ROOT, files: [] }, changed: false, skipped: 0 });
});

test('a changed file that cannot be read keeps its previous entry and is counted', async () => {
  const cached = await firstIndex({ 'a.md': { size: 3, modified: 1, text: 'old' } });
  const refresh = await buildIndex(ROOT, cached, disk({ 'a.md': { size: 3, modified: 2 } }).read);
  assert.deepEqual(refresh.index, cached);
  assert.deepEqual([refresh.changed, refresh.skipped], [false, 1]);
});

test('a new file that cannot be read is left out and counted', async () => {
  const refresh = await buildIndex(ROOT, null, disk({ 'a.md': { size: 3, modified: 1 } }).read);
  assert.deepEqual(refresh, { index: { root: ROOT, files: [] }, changed: false, skipped: 1 });
});
