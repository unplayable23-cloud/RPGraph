const {
  normalizeLmStudioReasoning,
  normalizeOllamaReasoning,
  normalizeReasoningCapabilities,
} = require('./reasoning.cjs');

// Provider model-list normalizers, shared by the desktop main process and the
// mobile bridge: a phone can reach the same LM Studio, Ollama or llama.cpp
// server over the network, and both must read its answer the same way.

function geminiModelId(model) {
  const name = typeof model?.name === 'string' ? model.name.trim() : '';
  const baseModelId = typeof model?.baseModelId === 'string' ? model.baseModelId.trim() : '';
  return (baseModelId || name.replace(/^models\//, '')).trim();
}

const geminiTtsVoices = [
  'Zephyr', 'Puck', 'Charon', 'Kore', 'Fenrir', 'Leda', 'Orus', 'Aoede',
  'Callirrhoe', 'Autonoe', 'Enceladus', 'Iapetus', 'Umbriel', 'Algieba',
  'Despina', 'Erinome', 'Algenib', 'Rasalgethi', 'Laomedeia', 'Achernar',
  'Alnilam', 'Schedar', 'Gacrux', 'Pulcherrima', 'Achird', 'Zubenelgenubi',
  'Vindemiatrix', 'Sadachbia', 'Sadaltager', 'Sulafat',
];

function geminiNormalizedModel(model) {
  const id = geminiModelId(model);
  if (!id) {
    return null;
  }
  const supportedGenerationMethods = stringArray(model?.supportedGenerationMethods);
  const description = `${model?.displayName ?? ''} ${model?.description ?? ''} ${id}`.toLowerCase();
  const canGenerate = supportedGenerationMethods.includes('generateContent');
  const isImage = description.includes('image') || description.includes('imagen');
  const isAudio = description.includes('audio') || description.includes('speech') || description.includes('tts');
  const hasVision = canGenerate && !description.includes('embedding') && !isAudio;
  const inputModalities = ['text'];
  if (hasVision || isImage) {
    inputModalities.push('image');
  }
  if (isAudio) {
    inputModalities.push('audio');
  }
  const outputModalities = [];
  if (canGenerate && !isImage && !isAudio) {
    outputModalities.push('text');
  }
  if (isImage) {
    outputModalities.push('image');
  }
  if (isAudio) {
    outputModalities.push('audio');
  }
  return {
    id,
    name: typeof model?.displayName === 'string' && model.displayName.trim()
      ? model.displayName.trim()
      : id,
    text: outputModalities.includes('text'),
    vision: hasVision,
    image: outputModalities.includes('image'),
    voice: outputModalities.includes('audio'),
    inputModalities,
    outputModalities,
    supportedVoices: isAudio ? geminiTtsVoices : [],
    supportedParameters: isAudio ? ['temperature'] : [],
    contextLength: Number.isFinite(model?.inputTokenLimit) ? model.inputTokenLimit : undefined,
    supportedGenerationMethods,
  };
}

function llamaCppModelEntries(result) {
  if (Array.isArray(result?.data)) return result.data;
  if (Array.isArray(result?.models)) return result.models;
  return Array.isArray(result) ? result : [];
}

function llamaCppNormalizedModel(model) {
  const id = [model?.id, model?.model].find((value) => typeof value === 'string' && value.trim())?.trim();
  if (!id) return null;
  const architecture = model?.architecture && typeof model.architecture === 'object' ? model.architecture : {};
  const inputModalities = stringArray(architecture.input_modalities);
  const rawStatus = typeof model?.status?.value === 'string' ? model.status.value : model?.status;
  const status = ['unloaded', 'loading', 'loaded', 'sleeping', 'failed'].includes(rawStatus) ? rawStatus : 'unknown';
  return {
    id,
    name: typeof model?.name === 'string' && model.name.trim() ? model.name.trim() : id,
    text: inputModalities.includes('text'),
    vision: inputModalities.includes('image'),
    status,
  };
}

function lmStudioLoadedInstanceIds(models, preferredModel) {
  const preferred = typeof preferredModel === 'string' ? preferredModel.trim() : '';
  const entries = lmStudioModelEntries(models);
  const loaded = entries
    .filter((model) => typeof model?.instance_id === 'string' && model.instance_id.trim())
    .filter((model) => {
      if (!preferred) {
        return true;
      }
      const key = lmStudioModelKey(model);
      return !key || key === preferred || model.instance_id === preferred;
    })
    .map((model) => model.instance_id.trim());
  return [...new Set(loaded)];
}

function lmStudioModelEntries(result) {
  if (Array.isArray(result?.data)) {
    return result.data;
  }
  if (Array.isArray(result?.models)) {
    return result.models;
  }
  return Array.isArray(result) ? result : [];
}

function lmStudioNormalizedModel(model) {
  const id = lmStudioModelKey(model);
  if (!id) {
    return null;
  }
  const capabilities = model?.capabilities && typeof model.capabilities === 'object'
    ? model.capabilities
    : {};
  const type = typeof model?.type === 'string' ? model.type : undefined;
  const architecture = typeof model?.architecture === 'string' ? model.architecture : undefined;
  return {
    id: id.trim(),
    name: lmStudioModelDisplayName(model, id).trim(),
    type,
    reasoning: normalizeLmStudioReasoning(capabilities.reasoning),
    architecture,
    vision: capabilities.vision === true || type === 'vlm',
    trainedForToolUse: capabilities.trained_for_tool_use === true,
  };
}

function ollamaModelId(model) {
  return [model?.model, model?.name]
    .find((value) => typeof value === 'string' && value.trim())
    ?.trim() ?? '';
}

function ollamaNormalizedModel(model, capabilities, thinking) {
  const id = ollamaModelId(model);
  if (!id) {
    return null;
  }
  // Older Ollama versions omit `capabilities` in /api/show; treat those
  // models as plain text models instead of dropping them.
  if (capabilities.length > 0 && !capabilities.includes('completion')) {
    return null;
  }
  return {
    id,
    name: typeof model?.name === 'string' && model.name.trim() ? model.name.trim() : id,
    reasoning: normalizeOllamaReasoning(thinking),
    thinkingSupported: capabilities.includes('thinking'),
    vision: capabilities.includes('vision'),
    trainedForToolUse: capabilities.includes('tools'),
  };
}

function openRouterNormalizedModel(model) {
  const id = typeof model?.id === 'string' ? model.id.trim() : '';
  if (!id) {
    return null;
  }
  const architecture = model?.architecture && typeof model.architecture === 'object'
    ? model.architecture
    : {};
  const inputModalities = stringArray(architecture.input_modalities);
  const outputModalities = stringArray(architecture.output_modalities);
  return {
    id,
    name: typeof model?.name === 'string' && model.name.trim() ? model.name.trim() : id,
    text: outputModalities.includes('text'),
    vision: inputModalities.includes('image'),
    image: outputModalities.includes('image'),
    voice: outputModalities.includes('audio') || outputModalities.includes('speech') || Array.isArray(model?.supported_voices),
    inputModalities,
    outputModalities,
    supportedVoices: stringArray(model?.supported_voices),
    supportedParameters: stringArray(model?.supported_parameters),
    reasoning: normalizeReasoningCapabilities(model?.reasoning),
    contextLength: Number.isFinite(model?.context_length) ? model.context_length : undefined,
    pricing: model?.pricing,
  };
}

function lmStudioModelKey(model) {
  return [model?.key, model?.model_key, model?.id, model?.model]
    .find((value) => typeof value === 'string' && value.trim());
}

function lmStudioModelDisplayName(model, key) {
  return [model?.display_name, model?.name, model?.path, key]
    .find((value) => typeof value === 'string' && value.trim()) ?? key;
}

function stringArray(value) {
  return Array.isArray(value)
    ? value.filter((entry) => typeof entry === 'string')
    : [];
}

function lmStudioEntryMatchesModel(entry, modelKey) {
  return [
    lmStudioModelKey(entry),
    entry?.identifier,
    entry?.identifier?.split?.(':')[0],
    entry?.modelKey,
    entry?.path,
    entry?.instance_id,
  ].some((value) => typeof value === 'string' && value.trim() === modelKey);
}

module.exports = {
  stringArray,
  lmStudioEntryMatchesModel,
  geminiModelId,
  geminiNormalizedModel,
  llamaCppModelEntries,
  llamaCppNormalizedModel,
  lmStudioLoadedInstanceIds,
  lmStudioModelEntries,
  lmStudioNormalizedModel,
  ollamaModelId,
  ollamaNormalizedModel,
  openRouterNormalizedModel,
};
