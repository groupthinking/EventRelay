/**
 * Resolve Upstash REST credentials from either the canonical
 * `UPSTASH_REDIS_REST_*` names or the `KV_REST_API_*` names that Vercel's
 * Upstash / KV marketplace integration injects. Both point at the same
 * Upstash-REST-compatible endpoint, so either naming is accepted.
 *
 * This module is intentionally dependency-free (only reads `process.env`) so it
 * is safe to import from the Next.js middleware/proxy edge entrypoint as well as
 * from server code.
 */
export type UpstashRestCredentials = {
  url: string;
  token: string;
};

/** Explicitly single-video previews must never use shared project credentials. */
export function isIsolatedVideoPreviewConfigured(): boolean {
  return process.env.VERCEL_ENV === 'preview' && (
    process.env.VERCEL_GIT_COMMIT_REF === 'chirp/uvai-preview-one-video' ||
    process.env.UVAI_PREVIEW_SINGLE_VIDEO_ID !== undefined
  );
}

function configuredHostname(value: string | undefined): string | null {
  if (!value?.trim()) return null;
  try {
    return new URL(value.trim()).hostname.toLowerCase().replace(/\.$/, '');
  } catch {
    return null;
  }
}

function resolveIsolatedPreviewRedisCredentials(): UpstashRestCredentials | null {
  const url = process.env.UVAI_PREVIEW_KV_REST_API_URL?.trim();
  const token = process.env.UVAI_PREVIEW_KV_REST_API_TOKEN?.trim();
  if (!url || !token) return null;

  let endpoint: URL;
  try {
    endpoint = new URL(url);
  } catch {
    return null;
  }
  if (endpoint.protocol !== 'https:' || endpoint.username || endpoint.password ||
      endpoint.pathname !== '/' || endpoint.search || endpoint.hash) return null;
  const isolatedHost = configuredHostname(url);
  if (isolatedHost === configuredHostname(process.env.UPSTASH_REDIS_REST_URL) ||
      isolatedHost === configuredHostname(process.env.KV_REST_API_URL) ||
      token === process.env.UPSTASH_REDIS_REST_TOKEN?.trim() ||
      token === process.env.KV_REST_API_TOKEN?.trim()) return null;

  return { url, token };
}

export function resolveUpstashRedisCredentials(): UpstashRestCredentials | null {
  if (isIsolatedVideoPreviewConfigured()) return resolveIsolatedPreviewRedisCredentials();
  // Never combine a URL from one credential family with another family's token.
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL?.trim();
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();
  if (upstashUrl && upstashToken) return { url: upstashUrl, token: upstashToken };
  const kvUrl = process.env.KV_REST_API_URL?.trim();
  const kvToken = process.env.KV_REST_API_TOKEN?.trim();
  if (kvUrl && kvToken) return { url: kvUrl, token: kvToken };
  return null;
}
