import assert from 'node:assert/strict';
import { test } from 'node:test';
import { describeMarkdown } from '../src/shared/markdown-meta.ts';

test('the first heading is the title and all headings are listed', () => {
  const meta = describeMarkdown('intro\n# Title\ntext\n## Part one\n### Detail ###\n');
  assert.deepEqual(meta, { title: 'Title', headings: 'Title\nPart one\nDetail' });
});

test('a text with no headings has an empty title', () => {
  assert.deepEqual(describeMarkdown('just text\n#hashtag'), { title: '', headings: '' });
});

test('hash lines inside code fences are not headings', () => {
  const text = '# Real\n```bash\n# a comment\n```\n~~~\n# another\n~~~\n## After';
  assert.equal(describeMarkdown(text).headings, 'Real\nAfter');
});
