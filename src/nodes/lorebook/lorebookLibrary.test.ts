import { describe, expect, it } from 'vitest';
import { applyLorebookScopeChange, buildLorebookCatalog } from './lorebookLibrary';

describe('buildLorebookCatalog', () => {
  const savedFiles = [
    { fileName: 'Sex_Toys.json', name: 'Sex Toys' },
    { fileName: 'Drug_Megabook.json', name: 'Drug Megabook' },
    { fileName: 'fucked-up-life-2-lorebook.json', name: 'Fucked Up Life 2' },
    { fileName: '2023-2026_Slang_Terms_-_Phrases.json', name: 'Slang Terms' },
  ];

  it('lists all saved lorebooks sorted Story -> Global -> Off so deactivated books remain toggleable', () => {
    const items = buildLorebookCatalog({
      savedFiles,
      storyFileNames: ['fucked-up-life-2-lorebook.json'],
      globalFileNames: ['Drug_Megabook.json'],
    });

    expect(items.map((item) => [item.fileName, item.scope, item.missing])).toEqual([
      ['fucked-up-life-2-lorebook.json', 'story', false],
      ['Drug_Megabook.json', 'global', false],
      ['Sex_Toys.json', 'off', false],
      ['2023-2026_Slang_Terms_-_Phrases.json', 'off', false],
    ]);
  });

  it('filters by filename or display name case-insensitively', () => {
    const items = buildLorebookCatalog({
      savedFiles,
      storyFileNames: [],
      globalFileNames: [],
      searchQuery: 'slang',
    });
    expect(items.map((item) => item.fileName)).toEqual(['2023-2026_Slang_Terms_-_Phrases.json']);
  });

  it('retains missing referenced files flagged as missing so they can still be turned off', () => {
    const items = buildLorebookCatalog({
      savedFiles: [],
      storyFileNames: ['removed-on-disk.json'],
      globalFileNames: [],
    });
    expect(items).toEqual([
      {
        fileName: 'removed-on-disk.json',
        displayName: 'removed on disk',
        scope: 'story',
        missing: true,
      },
    ]);
  });
});

describe('applyLorebookScopeChange', () => {
  it('switches cleanly between story, global, and off without duplicates', () => {
    const toGlobal = applyLorebookScopeChange({
      fileName: 'a.json',
      targetScope: 'global',
      storyFileNames: ['a.json', 'b.json'],
      globalFileNames: ['c.json'],
    });
    expect(toGlobal).toEqual({
      nextStoryFileNames: ['b.json'],
      nextGlobalFileNames: ['c.json', 'a.json'],
    });

    const toStory = applyLorebookScopeChange({
      fileName: 'a.json',
      targetScope: 'story',
      storyFileNames: toGlobal.nextStoryFileNames,
      globalFileNames: toGlobal.nextGlobalFileNames,
    });
    expect(toStory).toEqual({
      nextStoryFileNames: ['b.json', 'a.json'],
      nextGlobalFileNames: ['c.json'],
    });

    const toOff = applyLorebookScopeChange({
      fileName: 'a.json',
      targetScope: 'off',
      storyFileNames: toStory.nextStoryFileNames,
      globalFileNames: toStory.nextGlobalFileNames,
    });
    expect(toOff).toEqual({
      nextStoryFileNames: ['b.json'],
      nextGlobalFileNames: ['c.json'],
    });
  });
});
