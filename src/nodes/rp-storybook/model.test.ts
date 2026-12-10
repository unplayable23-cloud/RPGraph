import { describe, expect, it } from 'vitest';
import { emptyRpStorybook, normalizeRpStorybook, withAddedStorybookCharacterImage } from './model';

const pixel = { dataUrl: 'data:image/jpeg;base64,AAAA', size: 3, width: 1, height: 1 };

describe('withAddedStorybookCharacterImage', () => {
  const storybook = normalizeRpStorybook({ ...emptyRpStorybook, characters: [
    { id: 'mia', name: 'Mia', images: [] },
    { id: 'dan', name: 'Dan', images: [] },
  ] });

  it('adds a generated image to the chosen character only, with the next free id', () => {
    const once = withAddedStorybookCharacterImage(storybook, 'mia', pixel, '  Mia at the beach ');
    const twice = withAddedStorybookCharacterImage(once, 'mia', pixel, '');
    const mia = twice.characters.find((character) => character.id === 'mia')!;

    expect(mia.images.map((image) => image.id)).toEqual(['mia_image_01', 'mia_image_02']);
    expect(mia.images[0]).toMatchObject({ mimeType: 'image/jpeg', description: 'Mia at the beach', dataUrl: pixel.dataUrl });
    expect(twice.characters.find((character) => character.id === 'dan')!.images).toHaveLength(0);
  });

  it('refuses a character that is no longer in the Storybook', () => {
    expect(() => withAddedStorybookCharacterImage(storybook, 'gone', pixel, '')).toThrow('no longer exists');
  });
});
