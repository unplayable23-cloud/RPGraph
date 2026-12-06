const fsSync = require('node:fs');
const fs = require('node:fs/promises');
const path = require('node:path');
const { privateFileType } = require('./filenamePrivacy.cjs');

const sessionFormats = new Set(['rpgraph-session', 'rpgraph-encrypted-session']);

/**
 * The subfolder of files/ a stored file belongs in, or undefined to leave it
 * where it is. An encrypted filename carries its type in the name, so a
 * protected RP save is routed without being decrypted; lorebooks have no
 * filename prefix, so only a readable format identifies them.
 */
function storedFileFolder(fileName, format) {
  const privateType = privateFileType(fileName);
  if (privateType) return privateType === 'session' ? 'saves' : undefined;
  if (sessionFormats.has(format)) return 'saves';
  if (format === 'rpgraph-lorebook') return 'lorebooks';
  return undefined;
}

async function storedFileFormat(filePath) {
  try {
    const value = JSON.parse(await fs.readFile(filePath, 'utf8'));
    return typeof value?.format === 'string' ? value.format : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Moves RP saves and lorebooks out of files/ into their own folders, once.
 * Reports what it did; callers log it. Safe to run again: a file already in its
 * folder is not in files/ any more, and a name taken in the target is left alone
 * rather than overwritten.
 */
async function migrateStoredFileFolders(directory) {
  const moved = [];
  const skipped = [];
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error?.code === 'ENOENT') return { moved, skipped };
    throw error;
  }
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.toLowerCase().endsWith('.json')) continue;
    const filePath = path.join(directory, entry.name);
    const folder = storedFileFolder(entry.name, await storedFileFormat(filePath));
    if (!folder) continue;
    const targetPath = path.join(directory, folder, entry.name);
    if (fsSync.existsSync(targetPath)) {
      skipped.push({ fileName: entry.name, folder, reason: 'a file of that name is already there' });
      continue;
    }
    try {
      await fs.mkdir(path.join(directory, folder), { recursive: true });
      // rename, never copy-and-delete: an interrupted move cannot leave two
      // copies of a save, and never a half-written one.
      await fs.rename(filePath, targetPath);
      moved.push({ fileName: entry.name, folder });
    } catch (error) {
      skipped.push({ fileName: entry.name, folder, reason: String(error) });
    }
  }
  return { moved, skipped };
}

module.exports = { migrateStoredFileFolders, storedFileFolder };
