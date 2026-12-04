import assert from 'node:assert/strict';
import { test } from 'node:test';
import { splitMatches } from '../src/popup/highlight.ts';

test('marks every occurrence of every word, whatever its case', () => {
  assert.deepEqual(splitMatches('Note taking for notes', ['note', 'for']), [
    { text: 'Note', match: true },
    { text: ' taking ', match: false },
    { text: 'for', match: true },
    { text: ' ', match: false },
    { text: 'note', match: true },
    { text: 's', match: false },
  ]);
});

test('with no words the text comes back whole', () => {
  assert.deepEqual(splitMatches('plain', []), [{ text: 'plain', match: false }]);
  assert.deepEqual(splitMatches('', []), []);
});

test('characters with a meaning in a regular expression match literally', () => {
  assert.deepEqual(splitMatches('a.b (c)', ['.', '(c)']), [
    { text: 'a', match: false },
    { text: '.', match: true },
    { text: 'b ', match: false },
    { text: '(c)', match: true },
  ]);
});
