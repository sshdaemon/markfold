import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  childFolder,
  folderLabels,
  folderUrl,
  normalizeRoot,
  overlappingRoot,
  parentFolder,
} from '../src/shared/settings.ts';

test('normalizeRoot trims, drops trailing slashes and makes the path absolute', () => {
  assert.equal(normalizeRoot('  /Users/me/docs//  '), '/Users/me/docs');
  assert.equal(normalizeRoot('Users/me/docs'), '/Users/me/docs');
});

test('folderUrl encodes each part of the path and ends with a slash', () => {
  assert.equal(folderUrl('/Users/me/my docs/a#b'), 'file:///Users/me/my%20docs/a%23b/');
});

test('folderUrl of the disk root is file:///', () => {
  assert.equal(folderUrl('/'), 'file:///');
});

test('parentFolder and childFolder step up and down, with the disk root as the top', () => {
  assert.equal(parentFolder('/Users/me/docs'), '/Users/me');
  assert.equal(parentFolder('/Users'), '/');
  assert.equal(parentFolder('/'), '/');
  assert.equal(childFolder('/Users', 'me'), '/Users/me');
  assert.equal(childFolder('/', 'Users'), '/Users');
});

test('overlappingRoot finds a folder that is the same, inside or around the candidate', () => {
  const roots = ['/a/docs', '/b'];
  assert.equal(overlappingRoot(roots, '/a/docs'), '/a/docs');
  assert.equal(overlappingRoot(roots, '/a/docs/deep'), '/a/docs');
  assert.equal(overlappingRoot(roots, '/a'), '/a/docs');
  assert.equal(overlappingRoot(roots, '/'), '/a/docs');
  assert.equal(overlappingRoot(['/'], '/anything'), '/');
});

test('overlappingRoot ignores folders that only share the start of a name', () => {
  assert.equal(overlappingRoot(['/a/docs'], '/a/docs-old'), null);
  assert.equal(overlappingRoot(['/a/docs-old'], '/a/docs'), null);
  assert.equal(overlappingRoot([], '/a'), null);
});

test('folderLabels uses the last part of each path', () => {
  assert.deepEqual([...folderLabels(['/a/plans', '/b/notes'])], [
    ['/a/plans', 'plans'],
    ['/b/notes', 'notes'],
  ]);
});

test('folderLabels adds parent parts until two folders with the same name differ', () => {
  assert.deepEqual([...folderLabels(['/x/work/docs', '/x/home/docs', '/y/other'])], [
    ['/x/work/docs', 'work/docs'],
    ['/x/home/docs', 'home/docs'],
    ['/y/other', 'other'],
  ]);
});

test('normalizeRoot gives one spelling for doubled slashes and dot parts', () => {
  assert.equal(normalizeRoot('/a//docs'), '/a/docs');
  assert.equal(normalizeRoot('/a/./docs/'), '/a/docs');
  assert.equal(normalizeRoot('/a/x/../docs'), '/a/docs');
  assert.equal(normalizeRoot('/../..'), '/');
  assert.equal(normalizeRoot('/'), '/');
});

test('a second spelling of a listed folder is caught as an overlap once normalized', () => {
  assert.equal(overlappingRoot(['/a/docs'], normalizeRoot('/a/x/../docs/notes')), '/a/docs');
});
