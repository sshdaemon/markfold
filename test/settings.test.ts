import assert from 'node:assert/strict';
import { test } from 'node:test';
import { folderUrl, normalizeRoot } from '../src/shared/settings.ts';

test('normalizeRoot trims, drops trailing slashes and makes the path absolute', () => {
  assert.equal(normalizeRoot('  /Users/me/docs//  '), '/Users/me/docs');
  assert.equal(normalizeRoot('Users/me/docs'), '/Users/me/docs');
});

test('folderUrl encodes each part of the path and ends with a slash', () => {
  assert.equal(folderUrl('/Users/me/my docs/a#b'), 'file:///Users/me/my%20docs/a%23b/');
});
