import { isComfyImageConnection } from '../comfy/connectionRole';
import { isOpenAiCompatibleConnection, isOpenRouterConnection } from '../llm/providerKind';
import type { ConnectionPreset, ProviderConnectionHealth } from '../types';

/**
 * The user declared image generation on an OpenAI-compatible endpoint.
 *
 * Such endpoints expose no model catalogue, so `health.capabilities.image` is
 * never populated for them. Any guard that asks for reported capabilities has
 * to consult this instead, or the connection can be chosen as the image
 * provider and then refused at generation time.
 */
export function declaresImageGeneration(connection: ConnectionPreset): boolean {
  return isOpenAiCompatibleConnection(connection) &&
    connection.imageGeneration === true &&
    !!connection.model.trim();
}

export function isImageGenerationConnection(
  connection: ConnectionPreset,
  health?: ProviderConnectionHealth,
): boolean {
  return isComfyImageConnection(connection) || (
    isOpenRouterConnection(connection) && !!connection.model.trim() && health?.capabilities?.image === true
  ) || declaresImageGeneration(connection);
}

// ComfyUI support comes from inspecting the current workflow, never its filename.
export function supportsImageGenerationReferences(
  connection?: ConnectionPreset,
  health?: ProviderConnectionHealth,
): boolean {
  return !!connection && (isOpenRouterConnection(connection) || (
    isComfyImageConnection(connection) && health?.comfyImageReferences?.supported === true &&
    health.comfyImageReferences.workflowPath === (connection.comfyWorkflowPath ?? '')
  ));
}

export async function generateApiImages(request: {
  connection: ConnectionPreset;
  prompt: string;
  width: number;
  height: number;
  referenceImages?: string[];
  aspectRatio?: string;
}) {
  if (isOpenRouterConnection(request.connection)) {
    return window.rpgraph.generateOpenRouterImages(request);
  }
  if (isOpenAiCompatibleConnection(request.connection)) {
    return window.rpgraph.generateOpenAiCompatibleImages({
      connection: request.connection,
      prompt: request.prompt,
      width: request.width,
      height: request.height,
    });
  }
  throw new Error('The selected provider does not support image generation.');
}
