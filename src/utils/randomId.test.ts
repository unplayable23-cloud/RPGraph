import { afterEach, expect, test } from 'vitest';
import { randomId } from './randomId';

const UUID_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const realCrypto = globalThis.crypto;

afterEach(() => {
  Object.defineProperty(globalThis, 'crypto', { value: realCrypto, configurable: true });
});

function setCrypto(value: unknown) {
  Object.defineProperty(globalThis, 'crypto', { value, configurable: true });
}

test('uses crypto.randomUUID when the page is a secure context', () => {
  setCrypto({ randomUUID: () => '11111111-2222-4333-8444-555555555555' });
  expect(randomId()).toBe('11111111-2222-4333-8444-555555555555');
});

// The mobile companion is served over plain http on a LAN address, where
// randomUUID is undefined; calling it there used to throw and abort the turn.
test('falls back to getRandomValues when randomUUID is missing', () => {
  setCrypto({ getRandomValues: realCrypto.getRandomValues.bind(realCrypto) });
  const id = randomId();
  expect(id).toMatch(UUID_SHAPE);
  expect(id).not.toBe(randomId());
});

test('still returns a unique id without any WebCrypto', () => {
  setCrypto(undefined);
  const ids = new Set(Array.from({ length: 50 }, () => randomId()));
  expect(ids.size).toBe(50);
});

test('never throws for any of the three paths', () => {
  for (const value of [{ randomUUID: () => 'x' }, { getRandomValues: realCrypto.getRandomValues.bind(realCrypto) }, undefined]) {
    setCrypto(value);
    expect(() => randomId()).not.toThrow();
  }
});
