import test from 'node:test';
import assert from 'node:assert/strict';
import { BUILD_VERSION } from '../../src/version.js';
import { PATCH_NOTES } from '../../src/patchnotes.js';

test('BUILD_VERSION (version.js) syncs with PATCH_NOTES[0].version', () => {
  assert.equal(BUILD_VERSION, PATCH_NOTES[0].version);
});
