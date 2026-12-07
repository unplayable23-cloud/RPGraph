import { describe, expect, it } from 'vitest';

import {
  applyJsonPatchDocument,
  comfyWorkflowInspection,
  comfyWorkflowVariables,
  extractJsonObjectFromText,
  extractJsonValueFromText,
  replaceComfyWorkflowPlaceholders,
  withRandomizedComfySeeds,
} from './comfyWorkflow.cjs';

describe('applyJsonPatchDocument', () => {
  it('adds, replaces and removes without touching the original', () => {
    const original = { a: 1, b: { c: 2 }, list: [1, 2] };

    const patched = applyJsonPatchDocument(original, [
      { op: 'add', path: '/d', value: 4 },
      { op: 'replace', path: '/b/c', value: 9 },
      { op: 'remove', path: '/a' },
      { op: 'add', path: '/list/-', value: 3 },
    ]) as Record<string, unknown>;

    expect(patched).toEqual({ b: { c: 9 }, d: 4, list: [1, 2, 3] });
    expect(original).toEqual({ a: 1, b: { c: 2 }, list: [1, 2] });
  });

  it('decodes the escapes a JSON Pointer segment can carry', () => {
    const patched = applyJsonPatchDocument({ 'a/b': { '~x': 1 } }, [
      { op: 'replace', path: '/a~1b/~0x', value: 2 },
    ]) as Record<string, Record<string, unknown>>;

    expect(patched['a/b']['~x']).toBe(2);
  });

  it('refuses an unsupported operation and a path with no parent', () => {
    expect(() => applyJsonPatchDocument({}, [{ op: 'move', path: '/a', from: '/b' }]))
      .toThrow('Unsupported JSON Patch operation');
    expect(() => applyJsonPatchDocument({}, [{ op: 'add', path: '/a/b/c', value: 1 }]))
      .toThrow('does not exist');
  });
});

describe('extracting JSON from an LLM reply', () => {
  it('finds the value inside surrounding prose', () => {
    expect(extractJsonValueFromText('Here you go: [{"op":"add"}] — done')).toEqual([{ op: 'add' }]);
    expect(extractJsonObjectFromText('prose {"a":1} more')).toEqual({ a: 1 });
  });

  it('refuses a reply with no JSON in it', () => {
    expect(() => extractJsonObjectFromText('sorry, I cannot')).toThrow();
  });
});

describe('workflow placeholders', () => {
  it('replaces a whole-value placeholder with the typed value and interpolates the rest', () => {
    const filled = replaceComfyWorkflowPlaceholders(
      { width: '{{width}}', text: 'a {{prompt}} photo', kept: '{{unknown}}' },
      { width: 512, prompt: 'cat' },
    );

    expect(filled).toEqual({ width: 512, text: 'a cat photo', kept: '{{unknown}}' });
  });

  it('clamps dimensions and names the four lora slots', () => {
    const variables = comfyWorkflowVariables({ width: 20, height: 99999, loraSlots: [{ name: 'Character LoRA', strength: -1 }] });

    expect(variables.width).toBe(64);
    expect(variables.height).toBe(4096);
    // The character slot is a runtime stand-in, so it resolves to None.
    expect(variables.lora_01).toBe('None');
    expect(variables.lora_strength_01).toBe(0);
    expect(variables.lora_04).toBe('');
  });

  it('gives every seed input a fresh value so ComfyUI does not reuse its cache', () => {
    const workflow = { a: { class_type: 'KSampler', inputs: { seed: 1, noise_seed: 1, steps: 4 } } };

    const randomized = withRandomizedComfySeeds(workflow);

    expect(randomized.a.inputs.steps).toBe(4);
    expect(randomized.a.inputs.seed).not.toBe(1);
    expect(randomized.a.inputs.noise_seed).not.toBe(1);
  });
});

describe('comfyWorkflowInspection', () => {
  it('names a UI export as the thing that is missing', () => {
    const inspection = comfyWorkflowInspection({ nodes: [] });

    expect(inspection).toMatchObject({ ok: false, format: 'ui' });
    expect(inspection.missing).toContain('API workflow export');
  });

  it('lists what a voice workflow still needs', () => {
    const inspection = comfyWorkflowInspection(
      { tts: { class_type: 'X', inputs: { text: '{{speech_text}}' } } },
      'voice.json',
      'voice',
    );

    expect(inspection.missing).toEqual(['voice_audio']);
    expect(inspection.role).toBe('voice');
  });
});
