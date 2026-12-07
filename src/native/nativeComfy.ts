import { sha256 } from '@noble/hashes/sha2.js';

import {
  applyJsonPatchDocument,
  assertComfyWorkflowCompatible,
  comfyAudioMimeType,
  comfyAudioSaveNodeTypes,
  comfyHistoryErrorDetail,
  comfyHistoryOutputFiles,
  comfyImageSaveNodeTypes,
  comfyPromptFromWorkflow,
  comfyWorkflowFileName,
  comfyWorkflowRepairPrompt,
  comfyWorkflowInspection,
  comfyWorkflowRole,
  comfyWorkflowVariables,
  extractJsonValueFromText,
  extractJsonObjectFromText,
  prepareComfyImageReferences,
  replaceComfyWorkflowPlaceholders,
  withRandomizedComfySeeds,
  withTempOutputs,
  type ComfyInspection,
  type ComfyOutputFile,
  type ComfyPrompt,
  type ComfyWorkflowRole,
} from '../../shared/comfyWorkflow.cjs';
import type { ConnectionPreset } from '../types';
import { bytesToBase64 } from './nativeExport';
import type { NativeFs } from './nativeFiles';
import { abortSignalFor, providerFailure } from './nativeLlm';

/** Workflows the app ships are read from the web bundle; ones the user picked
 *  are copied into this folder in the app sandbox. */
export const importedComfyWorkflowDir = 'comfy-imported';

const defaultWorkflowPaths: Record<ComfyWorkflowRole, string> = {
  image: 'comfy-workflows/api-workflows-with-variables/image/Flux2-Klein-9B.json',
  voice: 'comfy-workflows/api-workflows-with-variables/voice/higgs_audio_v3-tts.json',
};

type Abort = (cancel: () => void) => void;

type ComfyRequest = {
  baseUrl?: string;
  timeoutMs?: number;
  workflowPath?: string;
  role?: ComfyWorkflowRole;
  deleteOutputs?: boolean;
  referenceImages?: string[];
  speechText?: string;
  sampleDataUrl?: string;
  // The image-generation inputs comfyWorkflowVariables reads.
  prompt?: string;
  width?: number;
  height?: number;
  checkpointName?: string;
  diffusionModelName?: string;
  vaeName?: string;
  textEncoderName?: string;
  steps?: number;
  cfg?: number;
  sampler?: string;
  scheduler?: string;
  loraSlots?: Array<{ name: string; strength: number }>;
};

export function comfyBaseUrl(baseUrl: unknown) {
  const parsed = new URL(typeof baseUrl === 'string' && baseUrl.trim() ? baseUrl.trim() : 'http://127.0.0.1:8188');
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('ComfyUI URL must use http or https.');
  }
  parsed.search = '';
  parsed.hash = '';
  return parsed.toString().replace(/\/+$/, '');
}

/** Keeps a workflow path inside the bundled folder or the app's own copies. */
export function validatedComfyWorkflowPath(workflowPath: unknown, role: ComfyWorkflowRole = 'image') {
  const path = typeof workflowPath === 'string' && workflowPath.trim()
    ? workflowPath.trim().replace(/\\/g, '/').replace(/^\.?\//, '')
    : defaultWorkflowPaths[comfyWorkflowRole(role)];
  if (path.includes('..') || !path.toLowerCase().endsWith('.json') ||
    !(path.startsWith(`${importedComfyWorkflowDir}/`) || path.startsWith('comfy-workflows/'))) {
    throw new Error('That is not a ComfyUI workflow this app can open.');
  }
  return path;
}

/** Connection failures must read as "ComfyUI is not reachable", which is what
 *  the desktop decides from an errno; fetch only gives a TypeError. */
function unreachable(error: unknown) {
  return error instanceof TypeError;
}

export type NativeComfyOptions = {
  fs: NativeFs;
  /** The app data root, read per call: signing in to an account moves it. */
  root: () => string;
  fetchImpl?: typeof fetch;
  /** Asks an LLM to repair a workflow; the bridge supplies its own client. */
  chatCompletion?: (request: { connection: ConnectionPreset; prompt: string; temperature?: number }) =>
    Promise<{ text: string }>;
  /** Imports a workflow the user picked and returns its stored name. */
  importWorkflow?: () => Promise<{ canceled: boolean; fileName?: string; json?: string }>;
};

export function createNativeComfy({ fs, root, fetchImpl = fetch, chatCompletion, importWorkflow }: NativeComfyOptions) {
  const endpoint = (baseUrl: unknown, route: string) => `${comfyBaseUrl(baseUrl)}/${route}`;

  async function requestComfyJson(baseUrl: unknown, route: string, init: RequestInit = {}, onAbort?: Abort) {
    const response = await fetchImpl(endpoint(baseUrl, route), {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init.headers ?? {}) },
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);
    const body = await response.text();
    return body ? (JSON.parse(body) as Record<string, unknown>) : {};
  }

  async function outputFileDataUrl(
    baseUrl: unknown,
    file: ComfyOutputFile,
    fallbackMimeType: string,
    onAbort?: Abort,
  ) {
    const params = new URLSearchParams({ filename: file.filename, type: file.type || 'output' });
    if (file.subfolder) params.set('subfolder', file.subfolder);
    const response = await fetchImpl(`${endpoint(baseUrl, 'view')}?${params.toString()}`, {
      signal: abortSignalFor(onAbort),
    });
    if (!response.ok) throw await providerFailure(response);
    const contentType = response.headers.get('content-type');
    const mimeType = contentType && contentType !== 'application/octet-stream' ? contentType : fallbackMimeType;
    return `data:${mimeType};base64,${bytesToBase64(new Uint8Array(await response.arrayBuffer()))}`;
  }

  /** The bundled workflows are web assets; imported ones live in the sandbox. */
  async function readWorkflow(workflowPath: string) {
    if (workflowPath.startsWith(`${importedComfyWorkflowDir}/`)) {
      return JSON.parse(await fs.readFile(`${root()}/${workflowPath}`)) as unknown;
    }
    const response = await fetchImpl(`./${workflowPath}`);
    if (!response.ok) throw new Error(`This build does not ship ${comfyWorkflowFileName(workflowPath)}.`);
    return (await response.json()) as unknown;
  }

  async function waitForHistory(baseUrl: unknown, workflow: ComfyPrompt, timeoutMs: unknown, onAbort?: Abort) {
    let cancelled = false;
    const cancel = () => { cancelled = true; };
    onAbort?.(cancel);

    const result = await requestComfyJson(baseUrl, 'prompt', {
      method: 'POST',
      body: JSON.stringify({ prompt: workflow, client_id: `rpgraph-${Date.now()}` }),
    });
    const promptId = result.prompt_id;
    if (typeof promptId !== 'string' || !promptId) throw new Error('ComfyUI did not return a prompt_id.');

    const safeTimeoutMs = Number.isFinite(timeoutMs)
      ? Math.min(15 * 60 * 1000, Math.max(5 * 1000, Number(timeoutMs)))
      : 3 * 60 * 1000;
    const startedAt = Date.now();

    while (Date.now() - startedAt < safeTimeoutMs) {
      if (cancelled) throw new Error('The ComfyUI run was cancelled.');
      const history = await requestComfyJson(baseUrl, `history/${encodeURIComponent(promptId)}`);
      if (history[promptId]) return { promptId, history };
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
    throw new Error(`Timed out waiting for ComfyUI prompt ${promptId}.`);
  }

  /** ComfyUI takes the sample through its image upload route; a stable name
   *  derived from the bytes means the same voice is uploaded only once. */
  async function uploadVoiceSample(baseUrl: unknown, sampleDataUrl: unknown, useTempStorage: boolean) {
    const match = /^data:(audio\/[a-z0-9.+-]+);base64,(.+)$/i.exec(String(sampleDataUrl ?? ''));
    if (!match) throw new Error('Choose a voice sample to clone from first.');
    const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
    const digest = [...sha256(bytes).subarray(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
    const fileName = `rpgraph-voice-${digest}.mp3`;

    const form = new FormData();
    form.set('image', new Blob([bytes], { type: match[1] }), fileName);
    form.set('overwrite', 'true');
    form.set('type', useTempStorage ? 'temp' : 'input');
    const response = await fetchImpl(endpoint(baseUrl, 'upload/image'), { method: 'POST', body: form });
    if (!response.ok) throw await providerFailure(response);
    const result = JSON.parse((await response.text()) || '{}') as Record<string, string>;

    const uploadedName = typeof result.name === 'string' && result.name.trim() ? result.name : fileName;
    const subfolder = typeof result.subfolder === 'string' ? result.subfolder : '';
    // The response reports where the file actually landed; a server that
    // ignored the requested temp storage falls back to the input directory.
    const storedType = result.type === 'temp' || result.type === 'output' ? result.type : 'input';
    const relativeName = subfolder ? `${subfolder}/${uploadedName}` : uploadedName;
    return {
      voiceAudioName: storedType === 'input' ? relativeName : `${relativeName} [${storedType}]`,
      file: { nodeId: '', filename: uploadedName, subfolder, type: storedType },
    };
  }

  async function deleteServerFile(baseUrl: unknown, file: ComfyOutputFile) {
    try {
      await requestComfyJson(baseUrl, 'delete', {
        method: 'POST',
        body: JSON.stringify({ filename: file.filename, subfolder: file.subfolder || '', type: file.type || 'output' }),
      });
      return true;
    } catch {
      const params = new URLSearchParams({ filename: file.filename, type: file.type || 'output' });
      if (file.subfolder) params.set('subfolder', file.subfolder);
      try {
        return (await fetchImpl(`${endpoint(baseUrl, 'view')}?${params.toString()}`, { method: 'DELETE' })).ok;
      } catch {
        return false;
      }
    }
  }

  async function uploadImageReference(baseUrl: unknown, dataUrl: string) {
    const match = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl);
    if (!match) throw new Error('Choose up to three JPEG, PNG, or WebP reference images.');
    const bytes = Uint8Array.from(atob(match[2]), (character) => character.charCodeAt(0));
    const digest = [...sha256(bytes).subarray(0, 8)].map((byte) => byte.toString(16).padStart(2, '0')).join('');

    const form = new FormData();
    form.set('image', new Blob([bytes], { type: match[1] }), `rpgraph-reference-${digest}.${match[1].split('/')[1]}`);
    form.set('type', 'temp');
    const response = await fetchImpl(endpoint(baseUrl, 'upload/image'), { method: 'POST', body: form });
    if (!response.ok) throw await providerFailure(response);
    const result = JSON.parse((await response.text()) || '{}') as Record<string, string>;
    if (typeof result.name !== 'string' || !result.name.trim()) {
      throw new Error('ComfyUI did not return an uploaded reference image name.');
    }
    const name = result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
    return result.type === 'temp' || result.type === 'output' ? `${name} [${result.type}]` : name;
  }

  return {
    checkComfyConnection: async (request: ComfyRequest) => {
      try {
        const stats = await requestComfyJson(request?.baseUrl, 'system_stats');
        return { ok: true, system: stats.system, devices: stats.devices };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    },

    listComfyModels: async (request: ComfyRequest & { category?: string }) => {
      try {
        const result = await requestComfyJson(request?.baseUrl, `models/${String(request?.category ?? '')}`);
        return Array.isArray(result) ? (result as unknown[]).filter((name) => typeof name === 'string') : [];
      } catch (error) {
        if (unreachable(error)) return [];
        throw error;
      }
    },

    listComfySamplersAndSchedulers: async (request: ComfyRequest) => {
      try {
        // KSampler's node schema enumerates every sampler and scheduler ComfyUI
        // supports as the first element of its input options tuple.
        const result = await requestComfyJson(request?.baseUrl, 'object_info/KSampler') as {
          KSampler?: { input?: { required?: Record<string, unknown[]> } };
        };
        const required = result.KSampler?.input?.required ?? {};
        const options = (key: string) => (Array.isArray(required[key]?.[0]) ? required[key][0] as unknown[] : [])
          .filter((name): name is string => typeof name === 'string');
        return { samplers: options('sampler_name'), schedulers: options('scheduler') };
      } catch (error) {
        if (unreachable(error)) return { samplers: [], schedulers: [] };
        throw error;
      }
    },

    freeComfyMemory: async (request: ComfyRequest) => {
      await requestComfyJson(request?.baseUrl, 'free', {
        method: 'POST',
        body: JSON.stringify({ unload_models: true, free_memory: true }),
      });
      // /free answers as soon as the unload is queued, not once the model is
      // out of VRAM; the desktop waits the same 1.5 s before loading anything.
      await new Promise((resolve) => setTimeout(resolve, 1500));
      return { ok: true };
    },

    inspectComfyWorkflow: async (request: ComfyRequest): Promise<ComfyInspection> => {
      const role = comfyWorkflowRole(request?.role);
      let workflowPath = '';
      try {
        workflowPath = validatedComfyWorkflowPath(request?.workflowPath, role);
        return comfyWorkflowInspection(await readWorkflow(workflowPath), workflowPath, role);
      } catch (error) {
        return {
          ok: false,
          format: 'unknown',
          role,
          modelSource: 'missing',
          placeholders: [],
          missing: [error instanceof Error ? error.message : String(error)],
          workflowPath,
          fileName: comfyWorkflowFileName(workflowPath),
        };
      }
    },

    selectComfyWorkflow: async () => {
      if (!importWorkflow) throw new Error('Choosing a workflow file is not available here.');
      const picked = await importWorkflow();
      if (picked.canceled || !picked.fileName || picked.json === undefined) return { canceled: true };
      // A picked file has no path this app can reopen, so it is copied in.
      const fileName = comfyWorkflowFileName(picked.fileName).replace(/[^A-Za-z0-9._-]+/g, '-');
      const workflowPath = `${importedComfyWorkflowDir}/${fileName.endsWith('.json') ? fileName : `${fileName}.json`}`;
      await fs.mkdir(`${root()}/${importedComfyWorkflowDir}`);
      await fs.writeFile(`${root()}/${workflowPath}`, picked.json);
      return { canceled: false, filePath: workflowPath, fileName: comfyWorkflowFileName(workflowPath) };
    },

    repairComfyWorkflow: async (request: ComfyRequest & { connection?: ConnectionPreset }) => {
      const role = comfyWorkflowRole(request?.role);
      const workflowPath = validatedComfyWorkflowPath(request?.workflowPath, role);
      const parsed = await readWorkflow(workflowPath);
      const inspection = comfyWorkflowInspection(parsed, workflowPath, role);
      if (inspection.ok) {
        return { ok: true, changed: false, inspection, workflowJson: JSON.stringify(parsed, null, 2) };
      }
      const connection = request?.connection;
      if (!chatCompletion || !connection?.model?.trim()) {
        throw new Error('Choose an LLM provider with a model before fixing the ComfyUI workflow.');
      }
      const { text } = await chatCompletion({
        connection,
        prompt: comfyWorkflowRepairPrompt(JSON.stringify(parsed, null, 2), inspection),
        temperature: 0.1,
      });

      const result = extractJsonValueFromText(text);
      const patch = Array.isArray(result)
        ? result
        : Array.isArray((result as { patch?: unknown[] })?.patch)
          ? (result as { patch: unknown[] }).patch
          : null;
      const fixed = patch
        ? applyJsonPatchDocument(parsed, patch)
        : result && typeof result === 'object' && !Array.isArray(result) ? result : null;
      if (!fixed) throw new Error('The LLM must return a JSON Patch array.');

      const fixedInspection = comfyWorkflowInspection(fixed, workflowPath, role);
      if (!fixedInspection.ok) {
        throw new Error(`The LLM returned a workflow that is still incompatible. Missing: ${fixedInspection.missing.join(', ')}.`);
      }
      return {
        ok: true,
        changed: true,
        inspection: fixedInspection,
        workflowJson: `${JSON.stringify(fixed, null, 2)}
`,
      };
    },

    applyComfyWorkflowRepair: async (request: ComfyRequest & { workflowJson?: string }) => {
      const role = comfyWorkflowRole(request?.role);
      const source = validatedComfyWorkflowPath(request?.workflowPath, role);
      const workflow = extractJsonObjectFromText(request?.workflowJson);
      // The workflows this app ships are read-only web assets, so a repair is
      // saved as the app's own copy and used from there afterwards.
      const workflowPath = source.startsWith(`${importedComfyWorkflowDir}/`)
        ? source
        : `${importedComfyWorkflowDir}/${comfyWorkflowFileName(source)}`;
      const inspection = assertComfyWorkflowCompatible(workflow, workflowPath, role);
      await fs.mkdir(`${root()}/${importedComfyWorkflowDir}`);
      await fs.writeFile(`${root()}/${workflowPath}`, `${JSON.stringify(workflow, null, 2)}
`);
      return { ok: true, inspection, workflowPath, fileName: comfyWorkflowFileName(workflowPath) };
    },

    runComfyWorkflowPath: async (request: ComfyRequest, onAbort?: Abort) => {
      const workflowPath = validatedComfyWorkflowPath(request?.workflowPath, 'image');
      const parsed = await readWorkflow(workflowPath);
      assertComfyWorkflowCompatible(parsed, workflowPath);
      const filled = replaceComfyWorkflowPlaceholders(parsed, comfyWorkflowVariables(request));
      const workflow = await prepareComfyImageReferences(
        comfyPromptFromWorkflow(filled),
        request?.referenceImages,
        (dataUrl) => uploadImageReference(request?.baseUrl, dataUrl),
      );
      if (request?.deleteOutputs === true) withTempOutputs(workflow, comfyImageSaveNodeTypes, 'PreviewImage');

      const { promptId, history } = await waitForHistory(request?.baseUrl, workflow, request?.timeoutMs, onAbort);
      const refs = comfyHistoryOutputFiles(promptId, history, 'images');
      if (!refs.length) {
        const detail = comfyHistoryErrorDetail(promptId, history);
        throw new Error(detail
          ? `ComfyUI image generation failed: ${detail}`
          : `ComfyUI prompt ${promptId} finished, but no output images were found in history.`);
      }
      const images = [];
      for (const image of refs) {
        images.push({ ...image, dataUrl: await outputFileDataUrl(request?.baseUrl, image, 'image/png') });
      }
      return { promptId, images };
    },

    runComfyVoiceWorkflowPath: async (request: ComfyRequest, onAbort?: Abort) => {
      const workflowPath = validatedComfyWorkflowPath(request?.workflowPath, 'voice');
      const parsed = await readWorkflow(workflowPath);
      assertComfyWorkflowCompatible(parsed, workflowPath, 'voice');
      const speechText = typeof request?.speechText === 'string' ? request.speechText.trim() : '';
      if (!speechText) throw new Error('Enter a text to speak before generating a voice clip.');

      const deleteServerFiles = request?.deleteOutputs === true;
      const sample = await uploadVoiceSample(request?.baseUrl, request?.sampleDataUrl, deleteServerFiles);
      const filled = replaceComfyWorkflowPlaceholders(parsed, {
        speech_text: speechText,
        voice_audio: sample.voiceAudioName,
      });
      const workflow = withRandomizedComfySeeds(comfyPromptFromWorkflow(filled));
      if (deleteServerFiles) withTempOutputs(workflow, comfyAudioSaveNodeTypes, 'PreviewAudio');

      let cleanupFailed = false;
      let sampleCleanupFailed = false;
      let result: { promptId: string; audio: Array<ComfyOutputFile & { dataUrl: string }> };
      try {
        const { promptId, history } = await waitForHistory(request?.baseUrl, workflow, request?.timeoutMs, onAbort);
        const refs = comfyHistoryOutputFiles(promptId, history, 'audio');
        if (!refs.length) {
          const detail = comfyHistoryErrorDetail(promptId, history);
          throw new Error(detail
            ? `ComfyUI voice generation failed: ${detail}`
            : `ComfyUI prompt ${promptId} finished, but no output audio was found in history.`);
        }
        const audio = [];
        for (const clip of refs) {
          const dataUrl = await outputFileDataUrl(request?.baseUrl, clip, comfyAudioMimeType(clip.filename));
          // Clips in the temp folder are cleaned up by ComfyUI itself; clips a
          // custom save node wrote elsewhere need the delete API.
          if (deleteServerFiles && clip.type !== 'temp' && !(await deleteServerFile(request?.baseUrl, clip))) {
            cleanupFailed = true;
          }
          audio.push({ ...clip, dataUrl });
        }
        result = { promptId, audio };
      } finally {
        // Remove the uploaded reference voice sample even when the run failed.
        // A sample in the temp folder is cleaned up by ComfyUI itself.
        if (deleteServerFiles && sample.file.type !== 'temp') {
          sampleCleanupFailed = !(await deleteServerFile(request?.baseUrl, sample.file));
        }
      }
      return { ...result, cleanupFailed: cleanupFailed || sampleCleanupFailed };
    },
  };
}
