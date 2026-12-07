const crypto = require('node:crypto');

async function uploadComfyImageReference(dataUrl, send) {
  const [, mimeType, data] = /^data:(image\/(?:png|jpeg|webp));base64,(.+)$/.exec(dataUrl);
  const buffer = Buffer.from(data, 'base64');
  const extension = mimeType.split('/')[1];
  const filename = `rpgraph-reference-${crypto.randomUUID()}.${extension}`;
  const boundary = `----rpgraph-${crypto.randomUUID()}`;
  const body = Buffer.concat([
    Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="${filename}"\r\nContent-Type: ${mimeType}\r\n\r\n`),
    buffer,
    Buffer.from(`\r\n--${boundary}\r\nContent-Disposition: form-data; name="type"\r\n\r\ntemp\r\n--${boundary}--\r\n`),
  ]);
  const result = await send({ method: 'POST', headers: {
    'Content-Type': `multipart/form-data; boundary=${boundary}`,
    'Content-Length': String(body.length),
  }, body });
  if (typeof result?.name !== 'string' || !result.name.trim()) {
    throw new Error('ComfyUI did not return an uploaded reference image name.');
  }
  const name = result.subfolder ? `${result.subfolder}/${result.name}` : result.name;
  return result.type === 'temp' || result.type === 'output' ? `${name} [${result.type}]` : name;
}

module.exports = { uploadComfyImageReference };
