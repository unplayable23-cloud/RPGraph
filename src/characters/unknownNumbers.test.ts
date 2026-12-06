import { describe, expect, it } from 'vitest';
import {
  isUnknownNumberIdentity,
  normalizeUnknownNumber,
  unknownNumberAccountId,
} from './unknownNumbers';

describe('isUnknownNumberIdentity', () => {
  it('accepts the shapes a story would actually write', () => {
    for (const value of ['+1 330 555 0137', '330-555-0137', '(330) 555-0137', '+13305550137', '555.0137.330']) {
      expect(isUnknownNumberIdentity(value), value).toBe(true);
    }
  });

  // This is the important half. A mistyped character name must keep failing
  // loudly, or the guard that caught the Randy Martinov bug is gone.
  it('rejects names, so a typo still fails loudly instead of inventing a contact', () => {
    for (const value of [
      'Randy Martinov',
      "Randy 'Ren' Martinov",
      'Shane D.',
      'Unknown',
      '',
      '   ',
      'Agent 47',
      '@whatsup:Shane Dixon',
    ]) {
      expect(isUnknownNumberIdentity(value), value).toBe(false);
    }
  });

  it('rejects numbers too short to be a phone number', () => {
    expect(isUnknownNumberIdentity('12345')).toBe(false);
    expect(isUnknownNumberIdentity('555-01')).toBe(false);
  });
});

describe('unknownNumberAccountId', () => {
  it('treats the same number written differently as one thread', () => {
    expect(unknownNumberAccountId('+1 330 555 0137')).toBe(unknownNumberAccountId('+13305550137'));
    expect(unknownNumberAccountId('(330) 555-0137')).toBe(unknownNumberAccountId('330.555.0137'));
  });

  it('keeps different numbers apart', () => {
    expect(unknownNumberAccountId('+1 330 555 0137')).not.toBe(unknownNumberAccountId('+1 330 555 0138'));
  });

  // The resolved account id is fed back through the same resolver on a later
  // pass. A prefixed id such as "unknown:13305550142" is not a valid number
  // identity, so the second pass threw "Unknown WhatsUp recipient" and the
  // message was lost after being parsed successfully.
  it('produces an id that resolves to itself, so a second pass cannot reject it', () => {
    const id = unknownNumberAccountId('+1 330 555 0142');
    expect(isUnknownNumberIdentity(id)).toBe(true);
    expect(unknownNumberAccountId(id)).toBe(id);
    expect(normalizeUnknownNumber(id)).toBe(id);
  });
});

describe('normalizeUnknownNumber', () => {
  it('canonicalizes whatever formatting the story used', () => {
    expect(normalizeUnknownNumber('  +1 330   555 0142 ')).toBe('+13305550142');
    expect(normalizeUnknownNumber('(330) 555-0142')).toBe('+3305550142');
  });

  it('matches the account id, so the contact and the thread agree', () => {
    expect(normalizeUnknownNumber('+1 330 555 0142')).toBe(unknownNumberAccountId('+1 330 555 0142'));
  });
});
