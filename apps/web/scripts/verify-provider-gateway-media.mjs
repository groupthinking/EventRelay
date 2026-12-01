// From repo root: node apps/web/scripts/verify-provider-gateway-media.mjs
// Add --run-link for one paid live attempt. Default validates request shapes only.
import assert from 'node:assert/strict';
const url = 'https://www.youtube.com/watch?v=pIW_8VyvCuQ';
const model = 'google/gemini-3.8-flash';
const prompt = 'Use only attached video and audio, never web search, captions, or title. Return JSON: visual_only and spoken_only, each null or {timestamp_seconds, detail}. If you did not receive either modality, return null for it.';
function build(media) {
  return [{ role: 'user', content: [{ type: 'text', text: prompt }, { type: 'file', mediaType: 'video/mp4', data: media }] }];
}
const link = build(new URL(url));
assert.equal(link[0].content[1].data.href, url);
assert.equal(link[0].content[1].mediaType, 'video/mp4');
const mockBytes = new Uint8Array([0, 0, 0, 0]);
assert.equal(build(mockBytes)[0].content[1].data, mockBytes);
assert.equal(build(mockBytes)[0].content[1].type, 'file');
if (process.argv.length === 2) {
  console.log(JSON.stringify({ model, link: url, requestShapes: 'PASS', upload: 'mock only', liveRequests: 0 }));
} else if (process.argv.length === 3 && process.argv[2] === '--run-link') {
  if (!process.env.AI_GATEWAY_API_KEY) throw new Error('Missing Gateway key; no request sent.');
  try {
    const { generateText } = await import('ai');
    const result = await generateText({
      model, messages: link, maxRetries: 0, maxOutputTokens: 512,
      abortSignal: AbortSignal.timeout(90_000),
      experimental_download: async (files) => files.map(() => null),
    });
    // Never accept HTTP success alone; compare the reported details against footage.
    console.log(JSON.stringify({ model, link: url, live: 'requires evidence review', text: result.text, usage: result.usage }));
  } catch (error) {
    // Do not log headers, raw request objects, or API keys.
    console.error(JSON.stringify({ error: error?.name, status: error?.statusCode ?? null,
      message: String(error?.message ?? 'Gateway call failed').replaceAll(process.env.AI_GATEWAY_API_KEY, '[REDACTED]').slice(0, 500) }));
    process.exitCode = 1;
  }
} else {
  console.error('Usage: node apps/web/scripts/verify-provider-gateway-media.mjs [--run-link]');
  process.exitCode = 2;
}
