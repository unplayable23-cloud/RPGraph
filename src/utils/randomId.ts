/**
 * `crypto.randomUUID` exists only in a secure context. The desktop app and
 * `http://localhost` qualify, but the mobile companion is served over plain
 * http on a LAN or tailnet address (`http://192.168.x.x:3040`), where it is
 * undefined and calling it throws `crypto.randomUUID is not a function`.
 * That killed any action that minted an id — running a turn, sending a
 * WhatsUp message — before it could start, with nothing shown to the user.
 *
 * `crypto.getRandomValues` is not secure-context gated, so phones still get
 * real randomness; the final branch is only for environments without WebCrypto.
 */
export function randomId(): string {
  const webCrypto: Crypto | undefined = globalThis.crypto;

  if (typeof webCrypto?.randomUUID === 'function') {
    return webCrypto.randomUUID();
  }

  if (typeof webCrypto?.getRandomValues === 'function') {
    const bytes = webCrypto.getRandomValues(new Uint8Array(16));
    // Mark it as a version 4, variant 1 UUID so the shape matches randomUUID.
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }

  const random = () => Math.random().toString(16).slice(2, 10);
  return `${Date.now().toString(16)}-${random()}-${random()}-${random()}`;
}
