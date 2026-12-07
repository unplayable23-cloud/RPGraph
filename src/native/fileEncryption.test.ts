import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';

import sessionVersions from '../session/formatVersions.json';
import {
  decryptFilePayload,
  encryptFilePayload,
  scryptParameters,
  type FileEnvelope,
} from './fileEncryption';

// scrypt at N=65536 costs a few hundred milliseconds per derivation, and every
// case here does at least one on each side.
const slow = 30_000;

const session = {
  format: 'rpgraph-session',
  formatVersion: sessionVersions.session,
  workflow: { formatVersion: sessionVersions.sessionWorkflow },
  timeline: [
    { kind: 'message', turnNumber: 1 },
    { kind: 'message', turnNumber: 7 },
    { kind: 'note' },
  ],
};

/** The desktop's half of the format, written straight onto node:crypto the way
 *  electron/main.cjs does, so a mismatch in either direction fails here. */
function desktopEncrypt(value: unknown, password: string, aad: string) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.scryptSync(password, salt, 32, { ...scryptParameters, maxmem: 128 * 1024 * 1024 });
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(aad));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value), 'utf8'), cipher.final()]);
  return {
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    authenticationTag: cipher.getAuthTag().toString('base64'),
    ciphertext: ciphertext.toString('base64'),
  };
}

function desktopDecrypt(envelope: FileEnvelope, password: string, aad: string) {
  const key = crypto.scryptSync(password, Buffer.from(envelope.salt, 'base64'), 32, {
    ...scryptParameters,
    maxmem: 128 * 1024 * 1024,
  });
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(envelope.iv, 'base64'));
  decipher.setAAD(Buffer.from(aad));
  decipher.setAuthTag(Buffer.from(envelope.authenticationTag, 'base64'));
  const plaintext = Buffer.concat([
    decipher.update(Buffer.from(envelope.ciphertext, 'base64')),
    decipher.final(),
  ]);
  return JSON.parse(plaintext.toString('utf8'));
}

function desktopSessionEnvelope(password: string, aad = 'rpgraph-encrypted-session:v3.0') {
  return {
    format: 'rpgraph-encrypted-session',
    envelopeFormatVersion: sessionVersions.encryptedSessionEnvelope,
    payloadFormat: session.format,
    payloadFormatVersion: session.formatVersion,
    workflowFormatVersion: session.workflow.formatVersion,
    latestTurnNumber: 7,
    encryption: 'aes-256-gcm',
    keyDerivation: 'scrypt',
    keyDerivationParameters: scryptParameters,
    ...desktopEncrypt(session, password, aad),
  } as FileEnvelope;
}

describe('file encryption compatibility', () => {
  it('opens an RP save the desktop wrote', async () => {
    const opened = await decryptFilePayload(desktopSessionEnvelope('hunter2'), 'hunter2');
    expect(opened).toEqual(session);
  }, slow);

  it('writes an RP save the desktop can open', async () => {
    const envelope = await encryptFilePayload('session', session, 'hunter2');

    expect(envelope).toMatchObject({
      format: 'rpgraph-encrypted-session',
      envelopeFormatVersion: sessionVersions.encryptedSessionEnvelope,
      payloadFormat: 'rpgraph-session',
      payloadFormatVersion: sessionVersions.session,
      workflowFormatVersion: sessionVersions.sessionWorkflow,
      latestTurnNumber: 7,
      encryption: 'aes-256-gcm',
      keyDerivation: 'scrypt',
    });
    expect(desktopDecrypt(envelope, 'hunter2', 'rpgraph-encrypted-session:v3.0')).toEqual(session);
  }, slow);

  it('round-trips a storybook and a character card with their own envelopes', async () => {
    const storybook = { format: 'rpgraph-storybook', version: '3.0.0', scenes: [] };
    const card = { format: 'rpgraph-character', version: '2.0.0', character: { name: 'Nova' } };

    const storybookEnvelope = await encryptFilePayload('storybook', storybook, 'pw');
    const cardEnvelope = await encryptFilePayload('character', card, 'pw');

    expect(storybookEnvelope.envelopeFormatVersion).toBe('2.0');
    expect(cardEnvelope.characterName).toBe('Nova');
    expect(desktopDecrypt(storybookEnvelope, 'pw', 'rpgraph-encrypted-storybook:v2.0')).toEqual(storybook);
    expect(desktopDecrypt(cardEnvelope, 'pw', 'rpgraph-encrypted-character:v2.0')).toEqual(card);
  }, slow);

  it('still opens an older envelope signed with its own aad', async () => {
    const envelope = desktopSessionEnvelope('pw', 'rpgraph-encrypted-session:v2.1');
    envelope.envelopeFormatVersion = '2.1';

    expect(await decryptFilePayload(envelope, 'pw')).toEqual(session);
  }, slow);
});

describe('file encryption refusals', () => {
  it('reports a wrong password without saying which part failed', async () => {
    await expect(decryptFilePayload(desktopSessionEnvelope('right'), 'wrong'))
      .rejects.toThrow('password is incorrect or the file is damaged');
  }, slow);

  it('rejects tampered ciphertext', async () => {
    const envelope = desktopSessionEnvelope('pw');
    const bytes = Buffer.from(envelope.ciphertext, 'base64');
    bytes[0] ^= 0xff;
    envelope.ciphertext = bytes.toString('base64');

    await expect(decryptFilePayload(envelope, 'pw')).rejects.toThrow('damaged');
  }, slow);

  it('rejects an envelope whose metadata does not match its payload', async () => {
    const envelope = desktopSessionEnvelope('pw');
    envelope.latestTurnNumber = 99;

    await expect(decryptFilePayload(envelope, 'pw')).rejects.toThrow('does not match its payload');
  }, slow);

  it('refuses weakened key derivation settings', async () => {
    const envelope = desktopSessionEnvelope('pw');
    envelope.keyDerivationParameters = { N: 1024, r: 8, p: 1 } as unknown as typeof scryptParameters;

    await expect(decryptFilePayload(envelope, 'pw')).rejects.toThrow('unsupported key derivation');
  }, slow);

  it('requires a password on both sides', async () => {
    await expect(encryptFilePayload('session', session, '')).rejects.toThrow('require a password');
    await expect(decryptFilePayload(desktopSessionEnvelope('pw'), '')).rejects.toThrow('require a password');
  });

  it('refuses a file that is not an RPGraph envelope', async () => {
    await expect(decryptFilePayload({ format: 'something-else' }, 'pw'))
      .rejects.toThrow('not a supported encrypted');
  });
});
