import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export type ShareRequest = {
  fileName: string;
  data: string;
  mimeType: string;
  /** base64 for binary payloads such as a JPEG. */
  encoding: 'utf8' | 'base64';
  title: string;
};

type ShareResult = { shared: boolean; uri?: string };

export type FileShare = (request: ShareRequest) => Promise<ShareResult>;

/** Strips anything that does not belong in a file name, matching the desktop. */
export function exportBaseName(name: unknown, fallback: string) {
  const cleaned = String(name ?? '')
    .replace(/[^A-Za-z0-9._-]+/g, '-')
    .slice(0, 80);
  return cleaned || fallback;
}

export function bytesToBase64(bytes: Uint8Array) {
  // Chunked: String.fromCharCode(...bytes) blows the argument limit on the
  // multi-megabyte audio and image payloads this also encodes.
  let binary = '';
  for (let at = 0; at < bytes.length; at += 8192) {
    binary += String.fromCharCode(...bytes.subarray(at, at + 8192));
  }
  return btoa(binary);
}

/** Writes the file into the app cache and hands it to the iOS share sheet,
 *  which is how a file leaves a sandboxed app. Dismissing the sheet rejects,
 *  and that is reported as "not shared" rather than as a failure. */
export const capacitorShare: FileShare = async (request) => {
  const path = `exports/${request.fileName}`;
  await Filesystem.writeFile({
    path,
    data: request.data,
    directory: Directory.Cache,
    recursive: true,
    ...(request.encoding === 'utf8' ? { encoding: Encoding.UTF8 } : {}),
  });
  const { uri } = await Filesystem.getUri({ path, directory: Directory.Cache });
  try {
    await Share.share({ title: request.title, files: [uri] });
  } catch {
    return { shared: false, uri };
  }
  return { shared: true, uri };
};
