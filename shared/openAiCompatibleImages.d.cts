export type OpenAiCompatibleImageRequest = {
  connection: { model?: string; baseUrl?: string; apiKey?: string };
  prompt: string;
  width: number;
  height: number;
  referenceImages?: string[];
};

export declare function openAiCompatibleImageBody(request: OpenAiCompatibleImageRequest): {
  model: string;
  prompt: string;
  size: string;
  n: number;
  response_format: string;
};

export declare function openAiCompatibleResponseImages(result: unknown): { images: string[] };
