import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import { LOREBOOK_FORMAT, LOREBOOK_VERSION, lorebookMetadata } from './lorebookFormat.cjs';

describe('lorebook format metadata', () => {
  it('accepts current-format lorebooks', () => {
    const lorebook = {
      format: LOREBOOK_FORMAT,
      version: LOREBOOK_VERSION,
      name: 'Book',
      entries: [{}, {}],
    };
    assert.deepEqual(lorebookMetadata(lorebook), {
      type: 'lorebook',
      protection: 'plain',
      formatVersion: LOREBOOK_VERSION,
      lorebookFormatVersion: LOREBOOK_VERSION,
      name: 'Book',
      entryCount: 2,
      compatible: true,
    });
  });

  it('marks mismatched formats and versions incompatible', () => {
    assert.equal(lorebookMetadata({ format: 'other', version: LOREBOOK_VERSION }).compatible, false);
    assert.equal(lorebookMetadata({ format: LOREBOOK_FORMAT, version: '9.9.9' }).compatible, false);
    assert.equal(lorebookMetadata({}).compatible, false);
    assert.equal(lorebookMetadata(undefined).compatible, false);
  });
});
