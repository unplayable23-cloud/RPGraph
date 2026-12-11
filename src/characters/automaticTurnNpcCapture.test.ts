import { afterEach, describe, expect, it, vi } from 'vitest';
import type { NodeLlmApi } from '../llm/NodeLlmApi';
import type { RpStorybookCharacterImage } from '../nodes/rp-storybook/model';
import {
  buildNpcCapturePrompt,
  buildNpcCaptureTurnText,
  buildNpcPortraitPrompt,
  detectTurnNpcAndContacts,
  detectTurnNpcCandidates,
  filterNpcCandidates,
  normalizeCandidateName,
  parseNpcCandidates,
  parseTurnNpcCaptureAnalysis,
  saveNpcCandidateToLibrary,
  saveNpcCandidateWithOptionalPortrait,
  type NpcCandidate,
} from './automaticTurnNpcCapture';

function candidate(overrides: Partial<NpcCandidate> = {}): NpcCandidate {
  return {
    name: 'Officer Miller',
    spoke: true,
    description: 'Parole officer.',
    appearance: 'Short grey hair, navy polo.',
    confidence: 'high',
    ...overrides,
  };
}

function llmReturning(text: string) {
  return { complete: async () => ({ text }) } as unknown as NodeLlmApi;
}

const CONTEXT = { outputText: 'Miller said something.', knownNames: [], connectionId: 'conn-1' };

describe('normalizeCandidateName', () => {
  it('treats casing, spacing and quotes as the same person', () => {
    expect(normalizeCandidateName("Randy 'Ren' Martinov")).toBe(normalizeCandidateName('randy  ren   MARTINOV'));
  });
});

describe('filterNpcCandidates', () => {
  // Real prose from this project is full of scenery people. Offering them is
  // what kills the feature, so anything short of named + speaking is dropped.
  it('drops anyone who did not speak', () => {
    expect(filterNpcCandidates([candidate({ spoke: false })], [])).toEqual([]);
  });

  it('drops uncertain detections rather than asking about them', () => {
    expect(filterNpcCandidates([candidate({ confidence: 'medium' })], [])).toEqual([]);
  });

  it('drops people who are already known or were refused before', () => {
    expect(filterNpcCandidates([candidate()], ['officer miller'])).toEqual([]);
    expect(filterNpcCandidates([candidate()], ["Officer  MILLER"])).toEqual([]);
  });

  it('drops duplicates within one turn', () => {
    const filtered = filterNpcCandidates([candidate(), candidate({ name: 'officer miller' })], []);
    expect(filtered).toHaveLength(1);
  });

  it('keeps a confident, named, speaking person', () => {
    expect(filterNpcCandidates([candidate()], ['Shane Dixon'])).toEqual([candidate()]);
  });

  it('drops raw phone numbers so unnamed unknown numbers are never offered as characters', () => {
    expect(
      filterNpcCandidates(
        [candidate({ name: '+13305550184' }), candidate({ name: '330-555-0184' }), candidate({ name: 'Byron Castella' })],
        [],
      ),
    ).toEqual([candidate({ name: 'Byron Castella' })]);
  });
});

describe('parseNpcCandidates', () => {
  it('reads candidates out of a reply with surrounding prose', () => {
    const parsed = parseNpcCandidates('Sure!\n{"candidates":[{"name":"Miller","spoke":true,"confidence":"high"}]}\nDone.');
    expect(parsed).toEqual([
      { name: 'Miller', spoke: true, description: '', appearance: '', confidence: 'high' },
    ]);
  });

  it('returns an empty list when the model correctly found nobody', () => {
    expect(parseNpcCandidates('{"candidates":[]}')).toEqual([]);
  });

  // An unreadable reply must stay distinguishable from "nobody qualified",
  // or a broken model silently looks like a quiet scene.
  it('returns undefined when the reply cannot be read', () => {
    expect(parseNpcCandidates('I could not do that.')).toBeUndefined();
    expect(parseNpcCandidates('{"candidates": not json}')).toBeUndefined();
  });
});

describe('turn NPC and contact analysis', () => {
  const number = '+1 330 555 0184';
  const reply = JSON.stringify({
    candidates: [{ name: 'Byron Castella', spoke: true, confidence: 'high' }],
    contacts: [{ ownerName: 'Randy Rorke', contactName: "Joe's Garage", phoneNumber: number, confidence: 'high' }],
    numberIntroductions: [{ ownerName: 'Randy Rorke', characterName: 'Byron Castella', phoneNumber: number, confidence: 'high' }],
  });

  it('keeps only explicitly mentioned phone numbers in extracted contact records', () => {
    expect(parseTurnNpcCaptureAnalysis(reply, `Randy finds ${number} on Maps.`)).toMatchObject({
      contacts: [{ ownerName: 'Randy Rorke', contactName: "Joe's Garage", phoneNumber: '+13305550184' }],
      numberIntroductions: [{ ownerName: 'Randy Rorke', characterName: 'Byron Castella', phoneNumber: '+13305550184' }],
    });
    // Made-up digits are dropped, the contact is not; an introduction needs its real number.
    expect(parseTurnNpcCaptureAnalysis(reply, "Randy finds Joe's Garage on Maps.")).toMatchObject({
      contacts: [{ contactName: "Joe's Garage", phoneNumber: undefined }], numberIntroductions: [] });
    // A country code may be present on one side only.
    expect(parseTurnNpcCaptureAnalysis(reply, 'The listing says (330) 555-0184.')?.contacts[0].phoneNumber).toBe('+13305550184');
  });

  it('returns the suggestions and contact records from one helper call', async () => {
    const complete = vi.fn(async () => ({ text: reply }));
    const result = await detectTurnNpcAndContacts({
      outputText: `Randy finds ${number}.`,
      knownNames: [],
      storyCharacters: ['Randy Rorke', 'Earl Pruitt'],
      nodeLlm: { complete } as unknown as NodeLlmApi,
      connectionId: 'conn-1',
    });
    expect(complete).toHaveBeenCalledTimes(1);
    expect(result.candidates.map((entry) => entry.name)).toEqual(['Byron Castella']);
    expect(result.contacts).toHaveLength(1);
    expect(result.numberIntroductions).toHaveLength(1);
  });
});

describe('detectTurnNpcCandidates', () => {
  it('suggests nobody and warns nothing when the model found nobody', async () => {
    const warnings: string[] = [];
    const found = await detectTurnNpcCandidates({
      ...CONTEXT,
      nodeLlm: llmReturning('{"candidates":[]}'),
      notifySystem: (_level, text) => warnings.push(text),
    });

    expect(found).toEqual([]);
    expect(warnings).toEqual([]);
  });

  it('warns and suggests nobody when the model fails, never guessing from the text', async () => {
    const warnings: string[] = [];
    const found = await detectTurnNpcCandidates({
      ...CONTEXT,
      nodeLlm: {
        complete: async () => {
          throw new Error('provider exploded');
        },
      } as unknown as NodeLlmApi,
      notifySystem: (_level, text) => warnings.push(text),
    });

    expect(found).toEqual([]);
    expect(warnings.join(' ')).toContain('provider exploded');
  });

  it('warns and suggests nobody when the reply is unreadable', async () => {
    const warnings: string[] = [];
    const found = await detectTurnNpcCandidates({
      ...CONTEXT,
      nodeLlm: llmReturning('no json here'),
      notifySystem: (_level, text) => warnings.push(text),
    });

    expect(found).toEqual([]);
    expect(warnings.join(' ')).toMatch(/no readable json/i);
  });

  it('does nothing at all without an LLM connection', async () => {
    const warnings: string[] = [];
    const found = await detectTurnNpcCandidates({
      ...CONTEXT,
      connectionId: undefined,
      notifySystem: (_level, text) => warnings.push(text),
    });

    expect(found).toEqual([]);
    expect(warnings).toEqual([]);
  });
});

describe('buildNpcCapturePrompt', () => {
  it('lists known names so the model does not re-offer them', () => {
    const prompt = buildNpcCapturePrompt('text', ['Shane Dixon', 'Gary Keller']);
    expect(prompt).toContain('Shane Dixon, Gary Keller');
    expect(prompt).toMatch(/never return these/i);
  });

  it('says an empty list is a correct answer', () => {
    expect(buildNpcCapturePrompt('text', [])).toMatch(/empty list is a correct and common answer/i);
  });

  it('covers direct phone/chat messages from unknown numbers and unsaved acquaintances', () => {
    const prompt = buildNpcCapturePrompt('text', ['Shane Dixon']);
    expect(prompt).toMatch(/phone|whatsup|chat message/i);
    expect(prompt).toMatch(/unknown.*number/i);
    expect(prompt).toMatch(/not listed/i);
  });

  it('asks for confirmed contact acquisitions and number introductions in the same analysis', () => {
    const prompt = buildNpcCapturePrompt('Randy confirms he found Earl on Maps.', [], ['Randy Rorke', 'Earl Pruitt'], 'I search Google Maps.');
    expect(prompt).toContain('I search Google Maps.');
    expect(prompt).toContain('public listing');
    expect(prompt).toContain('numberIntroductions');
    expect(prompt).toContain('Randy Rorke, Earl Pruitt');
  });
});

describe('buildNpcCaptureTurnText', () => {
  it('captures direct WhatsUp phone replies even when rpOutput is empty', () => {
    const text = buildNpcCaptureTurnText('', [
      {
        phoneMessage: true,
        phoneFrom: '+13305550184',
        phoneTo: "Randy 'Ren' Martinov",
        originalText: "Byron. Byron Castella. I was inside with you at Ross.",
      },
    ]);
    expect(text).toContain('[WhatsUp] +13305550184');
    expect(text).toContain('Byron Castella');
  });

  it('combines cleaned RP prose (without <visuals> CSS or <font> tags) with embedded WhatsUp & social DMs', () => {
    const text = buildNpcCaptureTurnText(
      '<font color="#B39DDB">"Ren. Shit."</font> *Byron opens the door.*\n<visuals><style>.x{color:red}</style><div>NOTE</div></visuals>\n<details><summary>Thoughts</summary><b>Byron Castella</b></details>',
      [
        {
          phoneMessage: true,
          phoneFrom: '+13305550184',
          phoneTo: "Randy 'Ren' Martinov",
          originalText: "Ren. It's Byron.",
        },
        {
          socialDirectMessage: {
            app: 'fotogram',
            messageId: 'dm-1',
            from: 'Elena Vance',
            fromHandle: 'elenav',
            to: "Randy 'Ren' Martinov",
            toHandle: 'renmart',
            text: 'Hey, still need that ride?',
            sentAt: '2026-11-03T20:35:00Z',
          },
          originalText: '',
        },
      ],
    );
    expect(text).toContain('"Ren. Shit."');
    expect(text).toContain('Byron Castella');
    expect(text).not.toContain('<font');
    expect(text).not.toContain('.x{color:red}');
    expect(text).toContain("[WhatsUp] +13305550184 to Randy 'Ren' Martinov: Ren. It's Byron.");
    expect(text).toContain("[fotogram] Elena Vance to Randy 'Ren' Martinov: Hey, still need that ride?");
  });
});

function samplePortrait(id = 'portrait-img-1'): RpStorybookCharacterImage {
  return {
    id,
    name: 'officer-miller-portrait.jpg',
    size: 1024,
    dataUrl: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
    width: 832,
    height: 1216,
    mimeType: 'image/jpeg',
    description: 'Short grey hair, navy polo.',
  };
}

describe('buildNpcPortraitPrompt', () => {
  it('seeds the portrait prompt from appearance and description', () => {
    const prompt = buildNpcPortraitPrompt(candidate());
    expect(prompt).toContain('Officer Miller');
    expect(prompt).toContain('Short grey hair, navy polo.');
  });

  it('falls back to description when appearance is empty', () => {
    const prompt = buildNpcPortraitPrompt(candidate({ appearance: '', description: 'Weathered bus driver.' }));
    expect(prompt).toContain('Weathered bus driver.');
  });
});

describe('saveNpcCandidateToLibrary and saveNpcCandidateWithOptionalPortrait', () => {
  const originalWindow = globalThis.window;

  afterEach(() => {
    if (originalWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      globalThis.window = originalWindow;
    }
  });

  function stubSaveCharacter(impl: (...args: unknown[]) => Promise<unknown>) {
    const saveCharacter = vi.fn(impl);
    (globalThis as unknown as { window: { rpgraph: { saveCharacter: typeof saveCharacter } } }).window = {
      rpgraph: { saveCharacter },
    };
    return saveCharacter;
  }

  it('attaches a prepared portrait as both gallery image and profileImage with overwrite=false', async () => {
    const saveCharacter = stubSaveCharacter(async () => ({ ok: true }));
    const portrait = samplePortrait();

    await saveNpcCandidateToLibrary(candidate(), { portrait });

    expect(saveCharacter).toHaveBeenCalledTimes(1);
    const [name, container, protection, password, overwrite, destination] = saveCharacter.mock.calls[0] as [
      string,
      { character: { images: RpStorybookCharacterImage[]; profileImage?: { imageId: string } } },
      string,
      string,
      boolean,
      string,
    ];
    expect(name).toBe('Officer Miller');
    expect(protection).toBe('plain');
    expect(password).toBe('');
    expect(overwrite).toBe(false);
    expect(destination).toBe('npc-characters');
    expect(container.character.images).toHaveLength(1);
    expect(container.character.images[0]?.id).toBe(portrait.id);
    expect(container.character.profileImage).toEqual({ imageId: portrait.id });
  });

  it('reports a save collision and never generates a portrait or overwrites', async () => {
    const saveCharacter = stubSaveCharacter(async () => {
      throw new Error('A character named Officer Miller already exists.');
    });
    const generatePortrait = vi.fn(async () => samplePortrait());

    await expect(
      saveNpcCandidateWithOptionalPortrait(candidate(), { generatePortrait }),
    ).rejects.toThrow(/already exists/i);
    expect(saveCharacter).toHaveBeenCalledTimes(1);
    expect(generatePortrait).not.toHaveBeenCalled();
  });

  it('keeps the character saved and warns when portrait generation fails', async () => {
    const saveCharacter = stubSaveCharacter(async () => ({ ok: true }));
    const warnings: string[] = [];
    const generatePortrait = vi.fn(async () => {
      throw new Error('ComfyUI offline');
    });

    const result = await saveNpcCandidateWithOptionalPortrait(candidate(), {
      generatePortrait,
      notifySystem: (_level, text) => warnings.push(text),
    });

    expect(result).toEqual({
      saved: true,
      portraitAttached: false,
      characterId: expect.any(String),
      portraitError: 'ComfyUI offline',
    });
    expect(saveCharacter).toHaveBeenCalledTimes(1);
    expect(saveCharacter.mock.calls[0]?.[4]).toBe(false);
    expect(warnings.join(' ')).toContain('ComfyUI offline');
    expect(warnings.join(' ')).toContain('Officer Miller');
  });

  it('saves character first (overwrite=false), then updates with generated portrait (overwrite=true)', async () => {
    const saveCharacter = stubSaveCharacter(async () => ({ ok: true }));
    const portrait = samplePortrait('gen-portrait-1');
    const generatePortrait = vi.fn(async () => portrait);

    const result = await saveNpcCandidateWithOptionalPortrait(candidate(), {
      generatePortrait,
    });

    expect(result).toMatchObject({ saved: true, portraitAttached: true, characterId: expect.any(String) });
    expect(saveCharacter).toHaveBeenCalledTimes(2);
    expect(saveCharacter.mock.calls[0]?.[4]).toBe(false);
    expect(saveCharacter.mock.calls[1]?.[4]).toBe(true);
    const secondContainer = saveCharacter.mock.calls[1]?.[1] as {
      character: { images: RpStorybookCharacterImage[]; profileImage?: { imageId: string } };
    };
    expect(secondContainer.character.profileImage).toEqual({ imageId: 'gen-portrait-1' });
    expect(secondContainer.character.images).toHaveLength(1);
  });

  it('overwrites the exact saved fileName returned by the first save (e.g. encrypted filenames)', async () => {
    const saveCharacter = stubSaveCharacter(async () => ({
      fileName: 'enc_9f3a2b1c.json',
      name: 'Officer Miller',
    }));
    const portrait = samplePortrait('gen-portrait-enc');
    const generatePortrait = vi.fn(async () => portrait);

    const result = await saveNpcCandidateWithOptionalPortrait(candidate(), {
      generatePortrait,
    });

    expect(result).toMatchObject({ saved: true, portraitAttached: true, characterId: expect.any(String) });
    expect(saveCharacter).toHaveBeenCalledTimes(2);
    expect(saveCharacter.mock.calls[0]?.[0]).toBe('Officer Miller');
    expect(saveCharacter.mock.calls[1]?.[0]).toBe('enc_9f3a2b1c.json');
    expect(saveCharacter.mock.calls[1]?.[4]).toBe(true);
  });
});
