/**
 * `navigator.clipboard` is undefined outside a secure context, which includes
 * the mobile companion on a plain-http LAN address. Reading has no fallback
 * there — `execCommand('paste')` is blocked — so this reports why instead of
 * throwing "Cannot read properties of undefined".
 */
export async function readTextFromClipboard(): Promise<string> {
  if (!navigator.clipboard?.readText) {
    throw new Error(
      'Clipboard reading is unavailable here. Browsers only allow it over https or on localhost — paste with the keyboard instead.',
    );
  }
  return navigator.clipboard.readText();
}

export async function copyTextToClipboard(text: string) {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Fall back for Electron/WebView contexts where clipboard exists but write permission is denied.
    }
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  const copied = document.execCommand('copy');
  textarea.remove();
  if (!copied) {
    throw new Error('Clipboard access is unavailable.');
  }
}
