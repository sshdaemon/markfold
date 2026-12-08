import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createSlugger, slugify } from '../src/viewer/headings.ts';

test('slugify lowercases, drops punctuation and turns spaces into dashes', () => {
  assert.equal(slugify('  4.1 Data model (v2)! '), '41-data-model-v2');
  assert.equal(slugify('snake_case and kebab-case'), 'snake_case-and-kebab-case');
});

test('slugify keeps letters of any alphabet', () => {
  assert.equal(slugify('Огляд рішення'), 'огляд-рішення');
});

test('the slugger numbers repeated headings and names empty ones', () => {
  const slug = createSlugger();
  assert.deepEqual([slug('Intro'), slug('Intro'), slug('intro'), slug('!!!')], ['intro', 'intro-1', 'intro-2', 'section']);
});

test('the slugger skips an anchor another heading already has', () => {
  const slug = createSlugger();
  assert.deepEqual([slug('Notes'), slug('Notes'), slug('Notes 1'), slug('Notes')], ['notes', 'notes-1', 'notes-1-1', 'notes-2']);
});
