import { gcm } from '@noble/ciphers/aes.js';
import { scryptAsync } from '@noble/hashes/scrypt.js';

import sessionVersions from '../session/formatVersions.json';
import storybookVersions from '../storybook/formatVersions.json';
import workflowVersions from '../workflow/formatVersions.json';

/** Must match electron/encryptionFormat.cjs: a file written here has to open on
 *  the desktop, and one written there has to open here. */
export const scryptParameters = { N: 65536, r: 8, p: 1 } as const;

export type EncryptedKind = 'session' | 'workflow' | 'storybook' | 'character';

type KindSpec = {
  format: string;
  envelopeFormatVersion: string;
  /** Additional authenticated data, byte-for-byte as the desktop writes it. */
  aad: string;
  /** Older envelopes signed with a different aad, still readable. */
  legacyAad: Record<string, string>;
};

const kinds: Record<EncryptedKind, KindSpec> = {
  session: {
    format: 'rpgraph-encrypted-session',
    envelopeFormatVersion: sessionVersions.encryptedSessionEnvelope,
    aad: 'rpgraph-encrypted-session:v3.0',
    legacyAad: { '2.1': 'rpgraph-encrypted-session:v2.1' },
  },
  workflow: {
    format: 'rpgraph-encrypted-workflow',
    envelopeFormatVersion: workflowVersions.encryptedWorkflowEnvelope,
    aad: 'rpgraph-encrypted-workflow:v3.0',
    legacyAad: { '2.0': 'rpgraph-encrypted-workflow:v2' },
  },
  storybook: {
    format: 'rpgraph-encrypted-storybook',
    envelopeFormatVersion: storybookVersions.encryptedStorybookEnvelope,
    aad: 'rpgraph-encrypted-storybook:v2.0',
    legacyAad: { '1.0': 'rpgraph-encrypted-storybook:v1' },
  },
  character: {
    format: 'rpgraph-encrypted-character',
    envelopeFormatVersion: storybookVersions.encryptedCharacterCardEnvelope,
    aad: 'rpgraph-encrypted-character:v2.0',
    legacyAad: { '1.0': 'rpgraph-encrypted-character:v1' },
  },
};

const encryptedKindsByFormat: Record<string, EncryptedKind> = Object.fromEntries(
  (Object.keys(kinds) as EncryptedKind[]).map((kind) => [kinds[kind].format, kind]),
);

export type FileEnvelope = {
  format: string;
  envelopeFormatVersion: string;
  payloadFormat: string;
  payloadFormatVersion: string;
  workflowFormatVersion?: string;
  latestTurnNumber?: number;
  characterName?: string;
  encryption: 'aes-256-gcm';
  keyDerivation: 'scrypt';
  keyDerivationParameters: typeof scryptParameters;
  salt: string;
  iv: string;
  authenticationTag: string;
  ciphertext: string;
};

const authenticationTagBytes = 16;

function toBase64(bytes: Uint8Array) {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function fromBase64(value: string) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
  return bytes;
}

function requiredPassword(password: unknown) {
  if (typeof password !== 'string' || !password) {
    throw new Error('Password-protected files require a password or PIN.');
  }
  return password;
}

/** AES-GCM comes from @noble/ciphers, not WebCrypto: the subtle API is absent
 *  outside a secure context, which src/utils/secureContextApis.test.ts guards
 *  against, and this code also has to work over plain http. */
async function fileCipher(password: string, salt: Uint8Array, iv: Uint8Array, aad: string) {
  const key = await scryptAsync(new TextEncoder().encode(password), salt, {
    ...scryptParameters,
    dkLen: 32,
  });
  return gcm(key, iv, new TextEncoder().encode(aad));
}

function payloadRecord(value: unknown) {
  if (!value || typeof value !== 'object') throw new Error('There is nothing to encrypt.');
  return value as Record<string, unknown>;
}

/** The payload version field differs by kind: sessions use formatVersion,
 *  storybooks and character cards use version. */
function payloadVersion(payload: Record<string, unknown>) {
  const value = payload.formatVersion ?? payload.version;
  return typeof value === 'string' ? value : '';
}

function latestSessionTurnNumber(payload: Record<string, unknown>) {
  const timeline = Array.isArray(payload.timeline) ? payload.timeline : [];
  return timeline.reduce((highest: number, entry: unknown) => {
    const record = entry as { kind?: string; turnNumber?: number } | null;
    return record?.kind === 'message' && Number.isFinite(record.turnNumber)
      ? Math.max(highest, Number(record.turnNumber))
      : highest;
  }, 0);
}

export async function encryptFilePayload(
  kind: EncryptedKind,
  value: unknown,
  password: string,
): Promise<FileEnvelope> {
  requiredPassword(password);
  const spec = kinds[kind];
  const payload = payloadRecord(value);
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await fileCipher(password, salt, iv, spec.aad);
  const sealed = cipher.encrypt(new TextEncoder().encode(JSON.stringify(payload)));
  // The tag is appended to the ciphertext; the envelope stores it separately.
  const split = sealed.length - authenticationTagBytes;

  const envelope: FileEnvelope = {
    format: spec.format,
    envelopeFormatVersion: spec.envelopeFormatVersion,
    payloadFormat: String(payload.format ?? ''),
    payloadFormatVersion: payloadVersion(payload),
    encryption: 'aes-256-gcm',
    keyDerivation: 'scrypt',
    keyDerivationParameters: scryptParameters,
    salt: toBase64(salt),
    iv: toBase64(iv),
    authenticationTag: toBase64(sealed.subarray(split)),
    ciphertext: toBase64(sealed.subarray(0, split)),
  };

  if (kind === 'session') {
    const workflow = payload.workflow as { formatVersion?: string } | undefined;
    envelope.workflowFormatVersion = workflow?.formatVersion;
    envelope.latestTurnNumber = latestSessionTurnNumber(payload);
  }
  if (kind === 'character') {
    const character = payload.character as { name?: string } | undefined;
    envelope.characterName = typeof character?.name === 'string' ? character.name : '';
  }
  return envelope;
}

export async function decryptFilePayload(envelope: unknown, password: string): Promise<unknown> {
  requiredPassword(password);
  const record = envelope as FileEnvelope | null;
  const kind = record?.format ? encryptedKindsByFormat[record.format] : undefined;
  if (!kind) throw new Error('This is not a supported encrypted RPGraph file.');
  const spec = kinds[kind];

  if (record!.encryption !== 'aes-256-gcm' || record!.keyDerivation !== 'scrypt') {
    throw new Error('This RPGraph file uses an unsupported encryption format.');
  }
  const parameters = record!.keyDerivationParameters;
  if (
    parameters?.N !== scryptParameters.N ||
    parameters.r !== scryptParameters.r ||
    parameters.p !== scryptParameters.p
  ) {
    throw new Error('This RPGraph file uses unsupported key derivation settings.');
  }

  const aad = spec.legacyAad[record!.envelopeFormatVersion] ?? spec.aad;
  let payload: Record<string, unknown>;
  try {
    const cipher = await fileCipher(password, fromBase64(record!.salt), fromBase64(record!.iv), aad);
    const sealed = new Uint8Array([
      ...fromBase64(record!.ciphertext),
      ...fromBase64(record!.authenticationTag),
    ]);
    payload = payloadRecord(JSON.parse(new TextDecoder().decode(cipher.decrypt(sealed))));
  } catch (error) {
    throw Object.assign(
      new Error('Unable to unlock this file. The password is incorrect or the file is damaged.'),
      { cause: error },
    );
  }

  // Same cross-check the desktop makes: the envelope must describe its payload.
  const mismatch = payload.format !== record!.payloadFormat
    || payloadVersion(payload) !== record!.payloadFormatVersion
    || (kind === 'session' && (
      (payload.workflow as { formatVersion?: string } | undefined)?.formatVersion !== record!.workflowFormatVersion
      || latestSessionTurnNumber(payload) !== record!.latestTurnNumber
    ));
  if (mismatch) {
    throw new Error('Encrypted file metadata does not match its payload.');
  }
  return payload;
}
