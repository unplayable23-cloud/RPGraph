export type PickedFile = {
  name: string;
  mimeType: string;
  size: number;
  /** Set for text picks; a data URL pick sets dataUrl instead. */
  text?: string;
  dataUrl?: string;
};

type PickOptions = {
  accept: string;
  multiple?: boolean;
  asDataUrl?: boolean;
};

export type FilePicker = (options: PickOptions) => Promise<PickedFile[]>;

export const jsonAccept = '.json,application/json';
export const imageAccept = 'image/*';
export const audioAccept = 'audio/*';

function readFile(file: File, asDataUrl: boolean) {
  return new Promise<PickedFile>((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error ?? new Error(`Could not read ${file.name}.`));
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      resolve({
        name: file.name,
        mimeType: file.type,
        size: file.size,
        ...(asDataUrl ? { dataUrl: result } : { text: result }),
      });
    };
    if (asDataUrl) reader.readAsDataURL(file);
    else reader.readAsText(file);
  });
}

/** Opens the platform picker through a file input, which on iOS is the system
 *  document or photo picker. No native plugin is involved.
 *  shortcut: a picker dismissed on a WebKit build that fires neither `change`
 *  nor `cancel` leaves this promise pending; revisit if that shows up on a real
 *  device. */
export const inputFilePicker: FilePicker = (options) => new Promise<PickedFile[]>((resolve, reject) => {
  const input = document.createElement('input');
  input.type = 'file';
  input.accept = options.accept;
  input.multiple = options.multiple ?? false;
  input.style.display = 'none';

  const finish = (files: PickedFile[]) => {
    input.remove();
    resolve(files);
  };

  input.addEventListener('cancel', () => finish([]));
  input.addEventListener('change', () => {
    const files = [...(input.files ?? [])];
    if (files.length === 0) {
      finish([]);
      return;
    }
    Promise.all(files.map((file) => readFile(file, options.asDataUrl ?? false)))
      .then(finish)
      .catch((error) => {
        input.remove();
        reject(error);
      });
  });

  document.body.append(input);
  input.click();
});

/** Picks the first free `name - N.json`, so an import never overwrites. */
export function freeImportName(fileName: string, taken: Iterable<string>) {
  const existing = new Set([...taken]);
  if (!existing.has(fileName)) return fileName;
  const base = fileName.replace(/\.json$/i, '');
  for (let slot = 2; ; slot += 1) {
    const candidate = `${base} - ${slot}.json`;
    if (!existing.has(candidate)) return candidate;
  }
}
