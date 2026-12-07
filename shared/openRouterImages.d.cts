export type OpenRouterImageRequest = {
  connection: { model?: string; baseUrl?: string; apiKey?: string };
  prompt: string;
  width?: number;
  height?: number;
  aspectRatio?: string;
  referenceImages?: string[];
};

export declare function openRouterImageBody(request: OpenRouterImageRequest): Record<string, unknown>;

export declare function openRouterResponseImages(result: unknown): { images: string[] };
