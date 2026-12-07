import { describe, expect, it, vi } from 'vitest';

import type { ConnectionPreset } from '../types';
import { comfyBaseUrl, createNativeComfy, importedComfyWorkflowDir, validatedComfyWorkflowPath } from './nativeComfy';
import type { NativeFs } from './nativeFiles';

function memoryFs(seed: Record<string, string> = {}) {
  const files = new Map<string, string>(Object.entries(seed));
  const fs: NativeFs = {
    readFile: async (path) => {
      const contents = files.get(path);
      if (contents === undefined) throw new Error(`ENOENT ${path}`);
      return contents;
    },
    writeFile: async (path, contents) => { files.set(path, contents); },
    readdir: async () => [],
    modifiedAt: async () => 0,
    mkdir: async () => {},
    remove: async (path) => { files.delete(path); },
    removeDirectory: async () => {},
    rename: async () => {},
  };
  return { fs, files };
}

/** The smallest workflow the compatibility check accepts for images. */
function imageWorkflow() {
  return {
    loader: { class_type: 'CheckpointLoaderSimple', inputs: { ckpt_name: '{{checkpoint}}' } },
    lora: { class_type: 'LoraLoader', inputs: { lora_name: '{{lora_01}}' } },
    vae: { class_type: 'VAELoader', inputs: { vae_name: '{{vae}}' } },
    encoder: { class_type: 'CLIPLoader', inputs: { clip_name: '{{text_encoder}}' } },
    latent: { class_type: 'EmptyLatentImage', inputs: { width: '{{width}}', height: '{{height}}' } },
    text: { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}' } },
    save: { class_type: 'SaveImage', inputs: { images: ['latent', 0] } },
  };
}

function voiceWorkflow() {
  return {
    tts: { class_type: 'HiggsAudio', inputs: { text: '{{speech_text}}', audio: '{{voice_audio}}', seed: 1 } },
    save: { class_type: 'SaveAudio', inputs: { audio: ['tts', 0] } },
  };
}

type Reply = { json?: unknown; body?: Uint8Array; status?: number; contentType?: string };

/** Answers ComfyUI's routes in order of the route name they match. */
function comfyServer(replies: Record<string, Reply | Reply[]>) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const match = Object.keys(replies).find((route) => url.includes(route));
    const reply = match ? replies[match] : undefined;
    const answer = Array.isArray(reply) ? reply.shift() : reply;
    if (!answer) return new Response('not found', { status: 404 });
    if (answer.body) {
      return new Response(answer.body as unknown as BodyInit, {
        status: answer.status ?? 200,
        headers: answer.contentType ? { 'Content-Type': answer.contentType } : {},
      });
    }
    return new Response(JSON.stringify(answer.json ?? {}), { status: answer.status ?? 200 });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

function comfyWith(replies: Record<string, Reply | Reply[]>, seed: Record<string, string> = {}) {
  const { fs, files } = memoryFs(seed);
  const server = comfyServer(replies);
  const comfy = createNativeComfy({ fs, root: () => '', fetchImpl: server.fetchImpl });
  return { comfy, files, ...server };
}

describe('comfyBaseUrl', () => {
  it('defaults to the local server, drops query and fragment, and refuses other schemes', () => {
    expect(comfyBaseUrl('')).toBe('http://127.0.0.1:8188');
    expect(comfyBaseUrl('http://box:8188/?x=1#y')).toBe('http://box:8188');
    expect(() => comfyBaseUrl('ftp://box')).toThrow('http or https');
  });
});

describe('validatedComfyWorkflowPath', () => {
  it('falls back to the shipped workflow for the role', () => {
    expect(validatedComfyWorkflowPath('')).toContain('/image/');
    expect(validatedComfyWorkflowPath('', 'voice')).toContain('/voice/');
  });

  it('refuses a path outside the workflow folders', () => {
    expect(() => validatedComfyWorkflowPath('comfy-workflows/../secrets.json')).toThrow('not a ComfyUI workflow');
    expect(() => validatedComfyWorkflowPath('/etc/passwd.json')).toThrow('not a ComfyUI workflow');
    expect(() => validatedComfyWorkflowPath('comfy-workflows/x.txt')).toThrow('not a ComfyUI workflow');
    expect(validatedComfyWorkflowPath(`${importedComfyWorkflowDir}/mine.json`))
      .toBe(`${importedComfyWorkflowDir}/mine.json`);
  });
});

describe('native ComfyUI bridge', () => {
  it('reports a reachable server with its devices', async () => {
    const { comfy, calls } = comfyWith({ system_stats: { json: { system: { os: 'linux' }, devices: [{ name: 'gpu' }] } } });

    expect(await comfy.checkComfyConnection({ baseUrl: 'http://box:8188' }))
      .toEqual({ ok: true, system: { os: 'linux' }, devices: [{ name: 'gpu' }] });
    expect(calls[0].url).toBe('http://box:8188/system_stats');
  });

  it('reports an unreachable server instead of throwing', async () => {
    const { fs } = memoryFs();
    const comfy = createNativeComfy({
      fs,
      root: () => '',
      fetchImpl: (() => Promise.reject(new TypeError('Load failed'))) as unknown as typeof fetch,
    });

    expect(await comfy.checkComfyConnection({})).toMatchObject({ ok: false });
    // The model and sampler lists degrade to empty so the UI can still open.
    expect(await comfy.listComfyModels({ category: 'loras' })).toEqual([]);
    expect(await comfy.listComfySamplersAndSchedulers({})).toEqual({ samplers: [], schedulers: [] });
  });

  it('lists model names and skips entries that are not strings', async () => {
    const { comfy, calls } = comfyWith({ 'models/': { json: ['a.safetensors', 7, 'b.safetensors'] } });

    expect(await comfy.listComfyModels({ baseUrl: 'http://box:8188', category: 'checkpoints' }))
      .toEqual(['a.safetensors', 'b.safetensors']);
    expect(calls[0].url).toBe('http://box:8188/models/checkpoints');
  });

  it('reads samplers and schedulers out of the KSampler schema', async () => {
    const { comfy } = comfyWith({
      object_info: { json: { KSampler: { input: { required: { sampler_name: [['euler', 'dpmpp_2m']], scheduler: [['simple', 7]] } } } } },
    });

    expect(await comfy.listComfySamplersAndSchedulers({}))
      .toEqual({ samplers: ['euler', 'dpmpp_2m'], schedulers: ['simple'] });
  });

  it('asks the server to unload its models', async () => {
    const { comfy, calls } = comfyWith({ free: { json: {} } });

    expect(await comfy.freeComfyMemory({ baseUrl: 'http://box:8188' })).toEqual({ ok: true });
    expect(JSON.parse(String(calls[0].init?.body))).toEqual({ unload_models: true, free_memory: true });
  });

  it('inspects a workflow the app imported', async () => {
    const path = `${importedComfyWorkflowDir}/mine.json`;
    const { comfy } = comfyWith({}, { [`/${path}`]: JSON.stringify(imageWorkflow()) });

    const inspection = await comfy.inspectComfyWorkflow({ workflowPath: path });

    expect(inspection).toMatchObject({ ok: true, format: 'api', role: 'image', fileName: 'mine.json' });
    expect(inspection.placeholders).toContain('prompt');
  });

  it('reports the reason a workflow cannot be read instead of throwing', async () => {
    const { comfy } = comfyWith({});

    const inspection = await comfy.inspectComfyWorkflow({ workflowPath: `${importedComfyWorkflowDir}/gone.json` });

    expect(inspection.ok).toBe(false);
    expect(inspection.missing[0]).toContain('ENOENT');
  });

  it('runs an image workflow, fills its placeholders and returns the output image', async () => {
    const path = `${importedComfyWorkflowDir}/mine.json`;
    const { comfy, calls } = comfyWith({
      prompt: { json: { prompt_id: 'p1' } },
      'history/': { json: { p1: { outputs: { save: { images: [{ filename: 'out.png', type: 'output' }] } } } } },
      view: { body: new Uint8Array([1, 2, 3]), contentType: 'image/png' },
    }, { [`/${path}`]: JSON.stringify(imageWorkflow()) });

    const result = await comfy.runComfyWorkflowPath({
      baseUrl: 'http://box:8188', workflowPath: path, prompt: ' a cat ', width: 512, height: 768,
    });

    expect(result.promptId).toBe('p1');
    expect(result.images[0]).toMatchObject({ filename: 'out.png', dataUrl: 'data:image/png;base64,AQID' });
    const sent = JSON.parse(String(calls[0].init?.body)).prompt;
    expect(sent.text.inputs.text).toBe('a cat');
    expect(sent.latent.inputs.width).toBe(512);
    expect(sent.latent.inputs.height).toBe(768);
    // An unfilled lora slot becomes an empty name, not the placeholder text.
    expect(sent.lora.inputs.lora_name).toBe('');
  });

  it('reroutes save nodes to previews when the outputs are not to be kept', async () => {
    const path = `${importedComfyWorkflowDir}/mine.json`;
    const { comfy, calls } = comfyWith({
      prompt: { json: { prompt_id: 'p1' } },
      'history/': { json: { p1: { outputs: { save: { images: [{ filename: 'out.png', type: 'temp' }] } } } } },
      view: { body: new Uint8Array([1]), contentType: 'image/png' },
    }, { [`/${path}`]: JSON.stringify(imageWorkflow()) });

    await comfy.runComfyWorkflowPath({ workflowPath: path, prompt: 'x', deleteOutputs: true });

    expect(JSON.parse(String(calls[0].init?.body)).prompt.save.class_type).toBe('PreviewImage');
  });

  it('explains an image run whose history carries an execution error', async () => {
    const path = `${importedComfyWorkflowDir}/mine.json`;
    const { comfy } = comfyWith({
      prompt: { json: { prompt_id: 'p1' } },
      'history/': {
        json: {
          p1: {
            outputs: {},
            status: {
              status_str: 'error',
              messages: [['execution_error', { node_type: 'KSampler', exception_message: 'out of memory' }]],
            },
          },
        },
      },
    }, { [`/${path}`]: JSON.stringify(imageWorkflow()) });

    await expect(comfy.runComfyWorkflowPath({ workflowPath: path, prompt: 'x' }))
      .rejects.toThrow('KSampler: out of memory');
  });

  it('refuses a workflow that is missing RPGraph placeholders', async () => {
    const path = `${importedComfyWorkflowDir}/bad.json`;
    const { comfy } = comfyWith({}, { [`/${path}`]: JSON.stringify({ n: { class_type: 'X', inputs: {} } }) });

    await expect(comfy.runComfyWorkflowPath({ workflowPath: path, prompt: 'x' }))
      .rejects.toThrow('not compatible with RPGraph');
  });

  it('uploads the voice sample, randomizes the seed and returns the clip', async () => {
    const path = `${importedComfyWorkflowDir}/voice.json`;
    const { comfy, calls } = comfyWith({
      'upload/image': { json: { name: 'rpgraph-voice-x.mp3', type: 'input', subfolder: '' } },
      prompt: { json: { prompt_id: 'v1' } },
      'history/': { json: { v1: { outputs: { save: { audio: [{ filename: 'out.wav', type: 'output' }] } } } } },
      view: { body: new Uint8Array([7]), contentType: 'audio/wav' },
    }, { [`/${path}`]: JSON.stringify(voiceWorkflow()) });

    const result = await comfy.runComfyVoiceWorkflowPath({
      workflowPath: path,
      speechText: '  hello  ',
      sampleDataUrl: 'data:audio/mpeg;base64,AQID',
    });

    expect(result.audio[0]).toMatchObject({ filename: 'out.wav', dataUrl: 'data:audio/wav;base64,Bw==' });
    expect(result.cleanupFailed).toBe(false);
    expect(calls[0].url).toContain('/upload/image');
    const sent = JSON.parse(String(calls[1].init?.body)).prompt;
    expect(sent.tts.inputs.text).toBe('hello');
    expect(sent.tts.inputs.audio).toBe('rpgraph-voice-x.mp3');
    expect(sent.tts.inputs.seed).not.toBe(1);
  });

  it('requires text before generating a voice clip', async () => {
    const path = `${importedComfyWorkflowDir}/voice.json`;
    const { comfy } = comfyWith({}, { [`/${path}`]: JSON.stringify(voiceWorkflow()) });

    await expect(comfy.runComfyVoiceWorkflowPath({ workflowPath: path, speechText: '  ' }))
      .rejects.toThrow('text to speak');
  });

  it('imports a picked workflow into the app folder', async () => {
    const { fs, files } = memoryFs();
    const comfy = createNativeComfy({
      fs,
      root: () => '',
      fetchImpl: comfyServer({}).fetchImpl,
      importWorkflow: async () => ({ canceled: false, fileName: 'My Flow.json', json: '{"a":1}' }),
    });

    const result = await comfy.selectComfyWorkflow();

    expect(result).toEqual({ canceled: false, filePath: `${importedComfyWorkflowDir}/My-Flow.json`, fileName: 'My-Flow.json' });
    expect(files.get(`/${importedComfyWorkflowDir}/My-Flow.json`)).toBe('{"a":1}');
  });

  it('saves a repair of a shipped workflow as the app own copy', async () => {
    const { fs, files } = memoryFs();
    const comfy = createNativeComfy({ fs, root: () => '', fetchImpl: comfyServer({}).fetchImpl });

    const result = await comfy.applyComfyWorkflowRepair({
      workflowPath: 'comfy-workflows/api-workflows-with-variables/image/Flux2-Klein-9B.json',
      workflowJson: JSON.stringify(imageWorkflow()),
    });

    expect(result).toMatchObject({
      ok: true,
      workflowPath: `${importedComfyWorkflowDir}/Flux2-Klein-9B.json`,
      fileName: 'Flux2-Klein-9B.json',
    });
    expect(files.has(`/${importedComfyWorkflowDir}/Flux2-Klein-9B.json`)).toBe(true);
  });

  it('refuses to save a repair that is still incompatible', async () => {
    const { fs } = memoryFs();
    const comfy = createNativeComfy({ fs, root: () => '', fetchImpl: comfyServer({}).fetchImpl });

    await expect(comfy.applyComfyWorkflowRepair({
      workflowPath: `${importedComfyWorkflowDir}/mine.json`,
      workflowJson: JSON.stringify({ n: { class_type: 'X', inputs: {} } }),
    })).rejects.toThrow('not compatible with RPGraph');
  });

  it('skips the LLM when the workflow already passes', async () => {
    const path = `${importedComfyWorkflowDir}/mine.json`;
    const { fs } = memoryFs({ [`/${path}`]: JSON.stringify(imageWorkflow()) });
    const chatCompletion = vi.fn();
    const comfy = createNativeComfy({ fs, root: () => '', fetchImpl: comfyServer({}).fetchImpl, chatCompletion });

    const result = await comfy.repairComfyWorkflow({ workflowPath: path });

    expect(result).toMatchObject({ ok: true, changed: false });
    expect(chatCompletion).not.toHaveBeenCalled();
  });

  it('applies the JSON patch an LLM returns for a broken workflow', async () => {
    const path = `${importedComfyWorkflowDir}/bad.json`;
    const broken = imageWorkflow();
    delete (broken as Record<string, unknown>).text;
    const { fs } = memoryFs({ [`/${path}`]: JSON.stringify(broken) });
    const chatCompletion = vi.fn(async () => ({
      text: JSON.stringify([
        { op: 'add', path: '/text', value: { class_type: 'CLIPTextEncode', inputs: { text: '{{prompt}}' } } },
      ]),
    }));
    const comfy = createNativeComfy({ fs, root: () => '', fetchImpl: comfyServer({}).fetchImpl, chatCompletion });

    const result = await comfy.repairComfyWorkflow({
      workflowPath: path,
      connection: { model: 'gpt-x' } as ConnectionPreset,
    });

    expect(result).toMatchObject({ ok: true, changed: true });
    expect(JSON.parse(result.workflowJson).text.inputs.text).toBe('{{prompt}}');
  });

  it('needs an LLM model before it can repair anything', async () => {
    const path = `${importedComfyWorkflowDir}/bad.json`;
    const { fs } = memoryFs({ [`/${path}`]: JSON.stringify({ n: { class_type: 'X', inputs: {} } }) });
    const comfy = createNativeComfy({ fs, root: () => '', fetchImpl: comfyServer({}).fetchImpl });

    await expect(comfy.repairComfyWorkflow({ workflowPath: path })).rejects.toThrow('Choose an LLM provider');
  });
  it('reports a voice sample the server would not delete afterwards', async () => {
    const path = `${importedComfyWorkflowDir}/voice.json`;
    const { comfy } = comfyWith({
      'upload/image': { json: { name: 'sample.mp3', type: 'input', subfolder: '' } },
      prompt: { json: { prompt_id: 'v1' } },
      'history/': { json: { v1: { outputs: { save: { audio: [{ filename: 'out.wav', type: 'temp' }] } } } } },
      // The clip is fetched, then neither the delete route nor the view
      // fallback accepts the sample's removal.
      view: [{ body: new Uint8Array([7]), contentType: 'audio/wav' }, { status: 500 }],
      delete: { status: 500 },
    }, { [`/${path}`]: JSON.stringify(voiceWorkflow()) });

    const result = await comfy.runComfyVoiceWorkflowPath({
      workflowPath: path,
      speechText: 'hello',
      sampleDataUrl: 'data:audio/mpeg;base64,AQID',
      deleteOutputs: true,
    });

    expect(result.audio).toHaveLength(1);
    expect(result.cleanupFailed).toBe(true);
  });
});
