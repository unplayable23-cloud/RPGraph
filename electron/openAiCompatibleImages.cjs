// Standard OpenAI Images API (`POST {baseUrl}/images/generations`), used by the
// many self-hosted and proxy endpoints that speak it. Unlike OpenRouter or
// Gemini there is no model catalogue to interrogate, so the connection carries
// a manual "can generate images" flag and this module only validates the call.

const SUPPORTED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

function openAiCompatibleImageBody(request) {
  const model = request?.connection?.model?.trim();
  const prompt = request?.prompt?.trim();
  if (!model) throw new Error('Choose an image model for this connection first.');
  if (!prompt) throw new Error('Enter an image prompt first.');

  const dimension = (value) => Number.isInteger(value) && value >= 64 && value <= 4096;
  if (!dimension(request.width) || !dimension(request.height)) {
    throw new Error('Image dimensions must be whole pixels from 64 through 4096.');
  }

  // The API has no reference-image field; sending them silently would look like
  // they were used, so refuse instead of pretending.
  if (Array.isArray(request.referenceImages) && request.referenceImages.length > 0) {
    throw new Error('This connection cannot use reference images. Use ComfyUI or OpenRouter for those.');
  }

  return {
    model,
    prompt,
    size: `${request.width}x${request.height}`,
    n: 1,
    response_format: 'b64_json',
  };
}

function openAiCompatibleResponseImages(result) {
  if (result?.error) {
    throw new Error(result.error.message || 'Image generation failed.');
  }

  const entries = Array.isArray(result?.data) ? result.data : [];
  if (entries.length === 0) {
    throw new Error('The provider finished without returning an image.');
  }

  const images = entries.map((entry) => {
    const data = typeof entry?.b64_json === 'string' ? entry.b64_json.trim() : '';
    if (!data) {
      // shortcut: hosted-URL responses are not downloaded, upgrade if an
      // endpoint worth supporting cannot return base64.
      if (typeof entry?.url === 'string' && entry.url.trim()) {
        throw new Error('This provider returned an image URL. RPGraph needs base64; the endpoint must support response_format "b64_json".');
      }
      throw new Error('The provider returned an unsupported or invalid image.');
    }
    const mimeType = entry?.media_type || entry?.mime_type || 'image/png';
    if (!/^[A-Za-z0-9+/]+={0,2}$/.test(data) || !SUPPORTED_MIME_TYPES.includes(mimeType)) {
      throw new Error('The provider returned an unsupported or invalid image.');
    }
    return `data:${mimeType};base64,${data}`;
  });

  return { images };
}

module.exports = { openAiCompatibleImageBody, openAiCompatibleResponseImages };
