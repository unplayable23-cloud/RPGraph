// ComfyUI workflow JSON handling, shared by the desktop main process and the
// mobile bridge: both have to read the same workflow files and fill in the same
// placeholders, and a difference between them would silently produce a
// different image.

/** Last path segment, for either separator; `path` is not available here. */
function comfyWorkflowFileName(workflowPath) {
  const text = typeof workflowPath === 'string' ? workflowPath : '';
  return text.slice(Math.max(text.lastIndexOf('/'), text.lastIndexOf('\\')) + 1);
}

/** A seed ComfyUI has not executed before. `getRandomValues` is in both Node
 *  and the browser, unlike `crypto.randomInt`. */
function comfyRandomSeed() {
  const bytes = globalThis.crypto.getRandomValues(new Uint32Array(1));
  // Signed 32-bit range, as ComfyUI's seed inputs expect.
  return bytes[0] % 2 ** 31;
}

function comfyWorkflowRole(role) {
  return role === 'voice' ? 'voice' : 'image';
}

function isComfyApiPrompt(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return false;
  }
  const entries = Object.values(value);
  return entries.length > 0 && entries.every((entry) =>
    entry &&
    typeof entry === 'object' &&
    !Array.isArray(entry) &&
    typeof entry.class_type === 'string' &&
    entry.inputs &&
    typeof entry.inputs === 'object' &&
    !Array.isArray(entry.inputs),
  );
}

function comfyDimension(value, fallback) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(4096, Math.max(64, Math.round(value)))
    : fallback;
}

function extractComfyWorkflowPlaceholders(value, placeholders = new Set()) {
  if (typeof value === 'string') {
    for (const match of value.matchAll(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi)) {
      placeholders.add(String(match[1]).toLowerCase());
    }
    return placeholders;
  }
  if (Array.isArray(value)) {
    value.forEach((entry) => extractComfyWorkflowPlaceholders(entry, placeholders));
    return placeholders;
  }
  if (value && typeof value === 'object') {
    Object.values(value).forEach((entry) => extractComfyWorkflowPlaceholders(entry, placeholders));
  }
  return placeholders;
}

function comfyWorkflowInspection(value, workflowPath = '', role = 'image') {
  let format = 'unknown';
  let prompt = null;
  if (value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.nodes)) {
    format = 'ui';
  } else if (value && typeof value === 'object' && !Array.isArray(value) && isComfyApiPrompt(value.prompt)) {
    format = 'api';
    prompt = value.prompt;
  } else if (isComfyApiPrompt(value)) {
    format = 'api';
    prompt = value;
  }

  const placeholders = Array.from(extractComfyWorkflowPlaceholders(prompt ?? value)).sort();
  const placeholderSet = new Set(placeholders);
  const hasCheckpoint = placeholderSet.has('checkpoint');
  const hasDiffusionModel = placeholderSet.has('diffusion_model');
  const hasLora = placeholders.some((placeholder) => /^lora(_\d+)?$/.test(placeholder));
  const missing = [];

  if (format !== 'api') {
    missing.push(format === 'ui' ? 'API workflow export' : 'ComfyUI API workflow JSON');
  }
  if (placeholders.length === 0) {
    missing.push('RPGraph placeholders');
  }
  if (comfyWorkflowRole(role) === 'voice') {
    for (const required of ['speech_text', 'voice_audio']) {
      if (!placeholderSet.has(required)) {
        missing.push(required);
      }
    }
  } else {
    for (const required of ['width', 'height', 'prompt', 'vae', 'text_encoder']) {
      if (!placeholderSet.has(required)) {
        missing.push(required);
      }
    }
    if (!hasCheckpoint && !hasDiffusionModel) {
      missing.push('checkpoint or diffusion_model');
    }
    if (!hasLora) {
      missing.push('at least one lora placeholder');
    }
  }

  const modelSource = hasCheckpoint && hasDiffusionModel
    ? 'both'
    : hasCheckpoint
      ? 'checkpoint'
      : hasDiffusionModel
        ? 'diffusion_model'
        : 'missing';

  return {
    supportsImageReferences: role === 'image' && format === 'api' && supportsComfyImageReferences(prompt),
    ok: format === 'api' && missing.length === 0,
    format,
    role: comfyWorkflowRole(role),
    modelSource,
    placeholders,
    missing: Array.from(new Set(missing)),
    workflowPath,
    fileName: workflowPath ? comfyWorkflowFileName(workflowPath) : '',
  };
}

function assertComfyWorkflowCompatible(value, workflowPath = '', role = 'image') {
  const inspection = comfyWorkflowInspection(value, workflowPath, role);
  if (!inspection.ok) {
    throw new Error(
      `ComfyUI workflow is not compatible with RPGraph. Missing: ${inspection.missing.join(', ')}.`,
    );
  }
  return inspection;
}

function comfyPromptFromWorkflow(value) {
  if (value && typeof value === 'object' && !Array.isArray(value) && isComfyApiPrompt(value.prompt)) {
    return value.prompt;
  }
  if (isComfyApiPrompt(value)) {
    return value;
  }
  if (value && typeof value === 'object' && !Array.isArray(value) && Array.isArray(value.nodes)) {
    throw new Error('This looks like a ComfyUI UI workflow. Export/save it in API format first.');
  }
  throw new Error('This JSON does not look like a ComfyUI API workflow.');
}

function replaceComfyWorkflowPlaceholders(value, variables) {
  if (typeof value === 'string') {
    const exact = value.trim().match(/^\{\{\s*([a-z0-9_]+)\s*\}\}$/i);
    if (exact) {
      const key = exact[1].toLowerCase();
      return Object.prototype.hasOwnProperty.call(variables, key) ? variables[key] : value;
    }
    return value.replace(/\{\{\s*([a-z0-9_]+)\s*\}\}/gi, (match, key) => {
      const normalizedKey = String(key).toLowerCase();
      return Object.prototype.hasOwnProperty.call(variables, normalizedKey)
        ? String(variables[normalizedKey])
        : match;
    });
  }
  if (Array.isArray(value)) {
    return value.map((entry) => replaceComfyWorkflowPlaceholders(entry, variables));
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [
        key,
        replaceComfyWorkflowPlaceholders(entry, variables),
      ]),
    );
  }
  return value;
}

function comfyWorkflowVariables(request) {
  const loraSlots = Array.isArray(request?.loraSlots) ? request.loraSlots : [];
  const loraVariables = Object.fromEntries(
    [0, 1, 2, 3].flatMap((index) => {
      const slot = loraSlots[index];
      const fallbackName = '';
      const fallbackStrength = 1;
      const suffix = String(index + 1).padStart(2, '0');
      const slotName = typeof slot?.name === 'string' && slot.name.trim()
        ? slot.name.trim()
        : fallbackName;
      const runtimeSlotName = slotName === 'Character LoRA' ? 'None' : slotName;
      return [
        [
          `lora_${suffix}`,
          runtimeSlotName,
        ],
        [
          `lora_strength_${suffix}`,
          typeof slot?.strength === 'number' && Number.isFinite(slot.strength)
            ? Math.max(0, slot.strength)
            : fallbackStrength,
        ],
      ];
    }),
  );
  return {
    width: comfyDimension(request?.width, 832),
    height: comfyDimension(request?.height, 1216),
    prompt: typeof request?.prompt === 'string' ? request.prompt.trim() : '',
    checkpoint: typeof request?.checkpointName === 'string' ? request.checkpointName.trim() : '',
    diffusion_model: typeof request?.diffusionModelName === 'string' ? request.diffusionModelName.trim() : '',
    vae: typeof request?.vaeName === 'string' ? request.vaeName.trim() : '',
    text_encoder: typeof request?.textEncoderName === 'string' ? request.textEncoderName.trim() : '',
    steps: typeof request?.steps === 'number' && Number.isFinite(request.steps) && request.steps > 0
      ? Math.min(150, Math.max(1, Math.round(request.steps)))
      : 4,
    cfg: typeof request?.cfg === 'number' && Number.isFinite(request.cfg) && request.cfg > 0
      ? Math.min(30, Math.max(0.1, Math.round(request.cfg * 10) / 10))
      : 1,
    sampler: typeof request?.sampler === 'string' && request.sampler.trim() ? request.sampler.trim() : 'euler',
    scheduler: typeof request?.scheduler === 'string' && request.scheduler.trim() ? request.scheduler.trim() : 'simple',
    ...loraVariables,
  };
}

function withTempOutputs(workflow, saveNodeTypes, previewNodeType) {
  for (const node of Object.values(workflow)) {
    if (node && typeof node === 'object' && saveNodeTypes.has(node.class_type)) {
      node.class_type = previewNodeType;
    }
  }
  return workflow;
}

// ComfyUI skips execution completely when a prompt is identical to an already
// executed one, and the new history entry then contains no outputs. Voice
// workflows use fixed seeds, so repeated generations of the same text would
// hit that cache; randomizing the seed inputs forces a real run every time.
function withRandomizedComfySeeds(workflow) {
  for (const node of Object.values(workflow)) {
    const inputs = node && typeof node === 'object' ? node.inputs : undefined;
    if (!inputs || typeof inputs !== 'object') {
      continue;
    }
    for (const seedKey of ['seed', 'noise_seed']) {
      if (typeof inputs[seedKey] === 'number') {
        inputs[seedKey] = comfyRandomSeed();
      }
    }
  }
  return workflow;
}

function supportsComfyImageReferences(workflow) {
  const nodes = Object.values(workflow ?? {});
  return nodes.some((node) => node?.class_type === 'LoadImage') &&
    nodes.some((node) => node?.class_type === 'TextEncodeQwenImage21');
}

// Only Qwen's optional image inputs are managed; unrelated workflow inputs stay intact.
async function prepareComfyImageReferences(workflow, references = [], upload) {
  if (!Array.isArray(references) || references.length > 3 || references.some((image) =>
    typeof image !== 'string' || !/^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))) {
    throw new Error('Choose up to three JPEG, PNG, or WebP reference images.');
  }
  const encoders = Object.values(workflow).filter((node) => node.class_type === 'TextEncodeQwenImage21');
  if (references.length && !supportsComfyImageReferences(workflow)) {
    throw new Error('This ComfyUI workflow does not support Qwen image references.');
  }
  const names = [];
  for (const reference of references) names.push(await upload(reference));
  for (const encoder of encoders) {
    for (let index = 0; index < 3; index += 1) {
      const key = `images.image_${index + 1}`;
      delete encoder.inputs[key];
      if (index < names.length) {
        // Dedicated nodes avoid modifying a loader used elsewhere in the graph.
        let id = `rpgraph_reference_${index + 1}`;
        while (Object.hasOwn(workflow, id)) id += '_';
        workflow[id] = { class_type: 'LoadImage', inputs: { image: names[index] } };
        encoder.inputs[key] = [id, 0];
      }
    }
  }
  return workflow;
}

const comfyAudioMimeTypesByExtension = {
  flac: 'audio/flac',
  mp3: 'audio/mpeg',
  ogg: 'audio/ogg',
  opus: 'audio/ogg',
  wav: 'audio/wav',
};
const comfyAudioSaveNodeTypes = new Set(['SaveAudio', 'SaveAudioMP3', 'SaveAudioOpus']);
const comfyImageSaveNodeTypes = new Set(['SaveImage']);

function comfyAudioMimeType(filename) {
  const extension = typeof filename === 'string'
    ? filename.slice(filename.lastIndexOf('.') + 1).toLowerCase()
    : '';
  return comfyAudioMimeTypesByExtension[extension] ?? 'audio/mpeg';
}

function comfyHistoryErrorDetail(promptId, history) {
  const status = history?.[promptId]?.status;
  if (!status || status.status_str !== 'error') {
    return '';
  }
  const messages = Array.isArray(status.messages) ? status.messages : [];
  for (const message of messages) {
    if (Array.isArray(message) && message[0] === 'execution_error') {
      const detail = message[1];
      const nodeType = typeof detail?.node_type === 'string' ? detail.node_type : '';
      const exceptionMessage = typeof detail?.exception_message === 'string'
        ? detail.exception_message.trim()
        : '';
      if (exceptionMessage) {
        return nodeType ? `${nodeType}: ${exceptionMessage}` : exceptionMessage;
      }
    }
  }
  return 'the ComfyUI execution failed';
}

function comfyHistoryOutputFiles(promptId, history, outputKey) {
  const promptHistory = history?.[promptId];
  const outputs = promptHistory?.outputs;
  if (!outputs || typeof outputs !== 'object') {
    return [];
  }

  const files = [];
  for (const [nodeId, output] of Object.entries(outputs)) {
    const outputFiles = Array.isArray(output?.[outputKey]) ? output[outputKey] : [];
    for (const file of outputFiles) {
      if (typeof file?.filename !== 'string' || !file.filename.trim()) {
        continue;
      }
      files.push({
        nodeId,
        filename: file.filename,
        subfolder: typeof file.subfolder === 'string' ? file.subfolder : '',
        type: typeof file.type === 'string' ? file.type : 'output',
      });
    }
  }
  return files;
}

function comfyVoiceWorkflowRepairPrompt(workflowJson, inspection) {
  return `You are fixing a ComfyUI voice generation workflow for RPGraph.

Return only a valid RFC 6902 JSON Patch array. Do not wrap it in Markdown. Do not explain. Do not return the complete workflow.

The patch must transform the provided workflow into a ComfyUI API workflow: an object whose node IDs map to nodes with class_type and inputs. Do not transform it into the ComfyUI UI graph format with nodes/links.

Keep the original workflow logic as much as possible, but make it RPGraph-compatible by using these exact placeholders:
- Text to speak: {{speech_text}} as the spoken text input of the text-to-speech node.
- Reference voice clip: {{voice_audio}} as the audio file name of the LoadAudio node that provides the voice to clone. Remove any audioUI preview inputs from that node.
- Do not invent other RPGraph placeholder names.
- The workflow must save its generated audio as an output. Replace preview-only audio nodes (like PreviewAudio) with a saving node such as SaveAudioMP3 with a filename_prefix input.

Current RPGraph check:
- Format: ${inspection.format}
- Missing: ${inspection.missing.join(', ') || 'none'}
- Existing placeholders: ${inspection.placeholders.join(', ') || 'none'}

Workflow JSON:
${workflowJson}`;
}

function comfyWorkflowRepairPrompt(workflowJson, inspection) {
  if (inspection.role === 'voice') {
    return comfyVoiceWorkflowRepairPrompt(workflowJson, inspection);
  }
  return `You are fixing a ComfyUI workflow for RPGraph.

Return only a valid RFC 6902 JSON Patch array. Do not wrap it in Markdown. Do not explain. Do not return the complete workflow.

The patch must transform the provided workflow into a ComfyUI API workflow: an object whose node IDs map to nodes with class_type and inputs. Do not transform it into the ComfyUI UI graph format with nodes/links.

Keep the original workflow logic as much as possible, but make it RPGraph-compatible by using these exact placeholders:
- Width: {{width}}
- Height: {{height}}
- Positive prompt text: {{prompt}}
- VAE file name: {{vae}}
- Text encoder or CLIP file name: {{text_encoder}}
- Use exactly the model loader style that fits this workflow:
  - If it loads a checkpoint, use {{checkpoint}} for the checkpoint file name.
  - If it loads a diffusion/UNET model, use {{diffusion_model}} for the diffusion model file name.
- Add at least one LoRA loader for character LoRAs. Use {{lora_01}} as the LoRA file name and {{lora_strength_01}} as its strength.
- If you add more optional LoRA slots, use {{lora_02}}, {{lora_strength_02}}, {{lora_03}}, {{lora_strength_03}}, {{lora_04}}, {{lora_strength_04}}.
- If a LoRA slot can be disabled, make it accept "None" as the model name.
- Do not invent other RPGraph placeholder names.

Current RPGraph check:
- Format: ${inspection.format}
- Missing: ${inspection.missing.join(', ') || 'none'}
- Existing placeholders: ${inspection.placeholders.join(', ') || 'none'}

Workflow JSON:
${workflowJson}`;
}

function extractJsonValueFromText(text) {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) {
    throw new Error('The LLM returned empty JSON.');
  }

  const candidates = [trimmed];
  for (const match of trimmed.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi)) {
    candidates.push(match[1].trim());
  }

  for (const candidate of candidates) {
    try {
      return JSON.parse(candidate);
    } catch {
      // Try the next candidate or balanced object extraction below.
    }
  }

  const start = trimmed.indexOf('{');
  const arrayStart = trimmed.indexOf('[');
  const valueStart = [start, arrayStart].filter((index) => index >= 0).sort((a, b) => a - b)[0];
  if (valueStart === undefined) {
    throw new Error('The LLM response did not contain JSON.');
  }

  const openChar = trimmed[valueStart];
  const closeChar = openChar === '[' ? ']' : '}';
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = valueStart; index < trimmed.length; index += 1) {
    const char = trimmed[index];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (char === '\\') {
        escaped = true;
      } else if (char === '"') {
        inString = false;
      }
      continue;
    }
    if (char === '"') {
      inString = true;
      continue;
    }
    if (char === openChar) {
      depth += 1;
    } else if (char === closeChar) {
      depth -= 1;
      if (depth === 0) {
        return JSON.parse(trimmed.slice(valueStart, index + 1));
      }
    }
  }

  throw new Error('The LLM response JSON was incomplete.');
}

function extractJsonObjectFromText(text) {
  const value = extractJsonValueFromText(text);
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Expected a JSON object.');
  }
  return value;
}

function decodeJsonPointerPath(pathValue) {
  if (pathValue === '') {
    return [];
  }
  if (typeof pathValue !== 'string' || !pathValue.startsWith('/')) {
    throw new Error('JSON Patch path must start with /.');
  }
  return pathValue
    .slice(1)
    .split('/')
    .map((part) => part.replace(/~1/g, '/').replace(/~0/g, '~'));
}

function jsonPatchParent(target, pathValue) {
  const parts = decodeJsonPointerPath(pathValue);
  if (parts.length === 0) {
    throw new Error('JSON Patch path cannot target the document root.');
  }
  let parent = target;
  for (const part of parts.slice(0, -1)) {
    if (!parent || typeof parent !== 'object') {
      throw new Error(`JSON Patch path does not exist: ${pathValue}`);
    }
    parent = parent[part];
  }
  return { parent, key: parts[parts.length - 1] };
}

function applyJsonPatchOperation(target, operation) {
  if (!operation || typeof operation !== 'object' || Array.isArray(operation)) {
    throw new Error('JSON Patch entries must be objects.');
  }
  const op = operation.op;
  if (op !== 'add' && op !== 'replace' && op !== 'remove') {
    throw new Error(`Unsupported JSON Patch operation: ${String(op)}`);
  }
  const { parent, key } = jsonPatchParent(target, operation.path);
  if (!parent || typeof parent !== 'object') {
    throw new Error(`JSON Patch path has no parent: ${operation.path}`);
  }
  if (Array.isArray(parent)) {
    if (op === 'add' && key === '-') {
      parent.push(operation.value);
      return;
    }
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0 || index >= parent.length + (op === 'add' ? 1 : 0)) {
      throw new Error(`Invalid JSON Patch array index: ${operation.path}`);
    }
    if (op === 'remove') {
      parent.splice(index, 1);
    } else if (op === 'add') {
      parent.splice(index, 0, operation.value);
    } else {
      parent[index] = operation.value;
    }
    return;
  }
  if (op === 'remove') {
    delete parent[key];
    return;
  }
  parent[key] = operation.value;
}

function applyJsonPatchDocument(value, patch) {
  if (!Array.isArray(patch)) {
    throw new Error('The LLM must return a JSON Patch array.');
  }
  let target = structuredClone(value);
  for (const operation of patch) {
    if (operation?.path === '') {
      if (operation.op !== 'replace' && operation.op !== 'add') {
        throw new Error(`Unsupported JSON Patch root operation: ${String(operation.op)}`);
      }
      target = operation.value;
      continue;
    }
    applyJsonPatchOperation(target, operation);
  }
  return target;
}

module.exports = {
  applyJsonPatchDocument,
  assertComfyWorkflowCompatible,
  comfyAudioMimeType,
  comfyAudioSaveNodeTypes,
  comfyHistoryErrorDetail,
  comfyHistoryOutputFiles,
  comfyImageSaveNodeTypes,
  comfyDimension,
  comfyPromptFromWorkflow,
  comfyVoiceWorkflowRepairPrompt,
  comfyWorkflowFileName,
  comfyWorkflowRepairPrompt,
  comfyWorkflowInspection,
  comfyWorkflowRole,
  comfyWorkflowVariables,
  extractComfyWorkflowPlaceholders,
  extractJsonObjectFromText,
  extractJsonValueFromText,
  isComfyApiPrompt,
  prepareComfyImageReferences,
  replaceComfyWorkflowPlaceholders,
  supportsComfyImageReferences,
  withRandomizedComfySeeds,
  withTempOutputs,
};
