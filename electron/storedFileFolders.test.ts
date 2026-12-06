import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { migrateStoredFileFolders, storedFileFolder } from './storedFileFolders.cjs';

describe('storedFileFolder', () => {
  it('routes plain and password-encrypted RP saves to saves', () => {
    expect(storedFileFolder('RandyM.json', 'rpgraph-session')).toBe('saves');
    expect(storedFileFolder('RandyM.json', 'rpgraph-encrypted-session')).toBe('saves');
  });

  it('routes lorebooks to lorebooks', () => {
    expect(storedFileFolder('Drug_Megabook.json', 'rpgraph-lorebook')).toBe('lorebooks');
  });

  it('leaves workflows and storybooks in files', () => {
    expect(storedFileFolder('default_normal_v43.json', 'rpgraph-workflow')).toBeUndefined();
    expect(storedFileFolder('Right_of_Way_v1.json', 'rpgraph-storybook')).toBeUndefined();
  });

  it('routes an encrypted filename by its prefix, without a readable format', () => {
    expect(storedFileFolder('RP1xQabc.json', undefined)).toBe('saves');
    expect(storedFileFolder('RP2xQabc.json', undefined)).toBe('saves');
    expect(storedFileFolder('WF1xQabc.json', undefined)).toBeUndefined();
    expect(storedFileFolder('SB1xQabc.json', undefined)).toBeUndefined();
  });

  it('leaves a file it cannot identify where it is', () => {
    expect(storedFileFolder('notes.json', undefined)).toBeUndefined();
    expect(storedFileFolder('notes.json', 'something-else')).toBeUndefined();
  });
});

describe('migrateStoredFileFolders', () => {
  let directory: string;

  beforeEach(async () => {
    directory = await fs.mkdtemp(path.join(os.tmpdir(), 'rpgraph-files-'));
  });

  afterEach(async () => {
    await fs.rm(directory, { recursive: true, force: true });
  });

  async function write(fileName: string, value: unknown) {
    await fs.writeFile(path.join(directory, fileName), JSON.stringify(value), 'utf8');
  }

  it('moves saves and lorebooks and leaves everything else', async () => {
    await write('Cast.json', { format: 'rpgraph-session' });
    await write('Book.json', { format: 'rpgraph-lorebook' });
    await write('Flow.json', { format: 'rpgraph-workflow' });
    await write('Story.json', { format: 'rpgraph-storybook' });
    await fs.writeFile(path.join(directory, 'broken.json'), '{ not json', 'utf8');

    const result = await migrateStoredFileFolders(directory);

    expect(result.moved.map((entry: { fileName: string }) => entry.fileName).sort())
      .toEqual(['Book.json', 'Cast.json']);
    expect((await fs.readdir(directory)).sort())
      .toEqual(['Flow.json', 'Story.json', 'broken.json', 'lorebooks', 'saves']);
    expect(await fs.readdir(path.join(directory, 'saves'))).toEqual(['Cast.json']);
    expect(await fs.readdir(path.join(directory, 'lorebooks'))).toEqual(['Book.json']);
  });

  it('never overwrites a file already in the target folder', async () => {
    await fs.mkdir(path.join(directory, 'saves'), { recursive: true });
    await fs.writeFile(path.join(directory, 'saves', 'Cast.json'), '{"format":"rpgraph-session","keep":true}', 'utf8');
    await write('Cast.json', { format: 'rpgraph-session', keep: false });

    const result = await migrateStoredFileFolders(directory);

    expect(result.moved).toEqual([]);
    expect(result.skipped).toHaveLength(1);
    expect(await fs.readFile(path.join(directory, 'saves', 'Cast.json'), 'utf8')).toContain('"keep":true');
    expect(await fs.readdir(directory)).toContain('Cast.json');
  });

  it('does nothing on a second run and tolerates a missing directory', async () => {
    await write('Cast.json', { format: 'rpgraph-session' });
    await migrateStoredFileFolders(directory);

    expect(await migrateStoredFileFolders(directory)).toEqual({ moved: [], skipped: [] });
    expect(await migrateStoredFileFolders(path.join(directory, 'gone')))
      .toEqual({ moved: [], skipped: [] });
  });
});
