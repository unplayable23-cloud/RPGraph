import { describe, expect, it } from 'vitest';

import { nextSessionSlotName, sessionSlotBaseName } from './sessionSlotNames';

describe('sessionSlotBaseName', () => {
  it('keeps a name that has no slot suffix', () => {
    expect(sessionSlotBaseName('RandyM_ReneeM')).toBe('RandyM_ReneeM');
  });

  it('strips a slot suffix', () => {
    expect(sessionSlotBaseName('RandyM_ReneeM - 7')).toBe('RandyM_ReneeM');
  });

  it('keeps a name that is only a number', () => {
    expect(sessionSlotBaseName('12')).toBe('12');
  });
});

describe('nextSessionSlotName', () => {
  it('numbers the first extra save 2', () => {
    expect(nextSessionSlotName('Cast', ['Cast'])).toBe('Cast - 2');
  });

  it('skips numbers already on disk', () => {
    expect(nextSessionSlotName('Cast', ['Cast', 'Cast - 2', 'Cast - 3'])).toBe('Cast - 4');
  });

  it('numbers siblings of a slot, not slots of a slot', () => {
    expect(nextSessionSlotName('Cast - 2', ['Cast', 'Cast - 2'])).toBe('Cast - 3');
  });

  it('ignores saves of other stories', () => {
    expect(nextSessionSlotName('Cast', ['Other - 2'])).toBe('Cast - 2');
  });
});
