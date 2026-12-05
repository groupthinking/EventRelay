import 'server-only';

import { resolveYouTubeSourceId } from '@/lib/video-source-identity';
import type { CaptionSegment } from '@/lib/youtube-captions';

/**
 * Optional native-caption lookup against the public Supadata API.
 *
 * `mode=native` returns existing captions only. This module never sends
 * `generate` or `auto`, and it does not poll a 202 job (that path can
 * start billed AI transcription). No key means no request.
 *
 * Docs: https://docs.supadata.ai/get-transcript
 */

export const SUPADATA_NATIVE_SOURCE = 'supadata-native' as const;
const SUPADATA_TRANSCRIPT_URL = 'https://api.supadata.ai/v1/transcript';
const LANGUAGE_PATTERN = /^[a-z]{2,3}(?:-[a-z]{2,4})?$/i;

export interface SupadataNativeTranscript {
  transcript: string;
  segments: CaptionSegment[];
  source: typeof SUPADATA_NATIVE_SOURCE;
  /** Supadata bills 1 credit for a native transcript request, including HTTP 206. */
  billableRequests: 1;
}

export function hasSupadataKey(): boolean {
  return Boolean(process.env.SUPADATA_API_KEY?.trim());
}

interface SupadataChunk {
  text?: unknown;
  offset?: unknown;
  duration?: unknown;
}

function normalizeLanguage(language: string): string {
  const trimmed = language.trim();
  return LANGUAGE_PATTERN.test(trimmed) ? trimmed : 'en';
}

export function segmentsFromSupadataPayload(payload: unknown): CaptionSegment[] | null {
  if (!payload || typeof payload !== 'object') return null;
  const record = payload as { content?: unknown; jobId?: unknown; job_id?: unknown };
  if (typeof record.jobId === 'string' || typeof record.job_id === 'string') return null;

  if (typeof record.content === 'string') {
    const text = record.content.replace(/\s+/g, ' ').trim();
    if (text.length < 40) return null;
    return [{ start: 0, duration: 0, text }];
  }
  if (!Array.isArray(record.content)) return null;

  const segments: CaptionSegment[] = [];
  for (const item of record.content) {
    if (!item || typeof item !== 'object') continue;
    const chunk = item as SupadataChunk;
    const text = typeof chunk.text === 'string' ? chunk.text.replace(/\s+/g, ' ').trim() : '';
    if (!text) continue;
    const offset = typeof chunk.offset === 'number' ? chunk.offset : 0;
    const duration = typeof chunk.duration === 'number' ? chunk.duration : 0;
    segments.push({
      start: Math.max(0, offset) / 1000,
      duration: Math.max(0, duration) / 1000,
      text,
    });
  }
  const transcript = segments.map((segment) => segment.text).join(' ').replace(/\s+/g, ' ').trim();
  if (segments.length === 0 || transcript.length < 40) return null;
  return segments;
}

/**
 * Fetch existing YouTube captions from Supadata. Returns null when the key
 * is unset, the URL is not YouTube, or the provider has no native transcript.
 */
export async function fetchSupadataNativeTranscript(
  url: string,
  language = 'en',
): Promise<SupadataNativeTranscript | null> {
  const apiKey = process.env.SUPADATA_API_KEY?.trim();
  if (!apiKey) return null;
  // Strict YouTube identity only — reject host-confused / path-traversal URLs.
  const videoId = resolveYouTubeSourceId(url);
  if (!videoId) return null;

  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const query = new URLSearchParams({
    url: watchUrl,
    lang: normalizeLanguage(language),
    text: 'false',
    mode: 'native',
  });

  let response: Response;
  try {
    response = await fetch(`${SUPADATA_TRANSCRIPT_URL}?${query.toString()}`, {
      method: 'GET',
      headers: {
        accept: 'application/json',
        'x-api-key': apiKey,
      },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    console.warn('[supadata-native] request failed:', error instanceof Error ? error.name : 'error');
    return null;
  }

  // 200 is a finished native transcript. 202 is an async job (do not poll).
  // 206 means no captions and still consumes a credit.
  if (response.status !== 200) {
    console.warn(`[supadata-native] status ${response.status}`);
    return null;
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch (error) {
    console.warn('[supadata-native] response was not JSON:', error instanceof Error ? error.name : 'error');
    return null;
  }
  const segments = segmentsFromSupadataPayload(payload);
  if (!segments) return null;
  const transcript = segments.map((segment) => segment.text).join(' ').replace(/\s+/g, ' ').trim();
  return {
    transcript,
    segments,
    source: SUPADATA_NATIVE_SOURCE,
    billableRequests: 1,
  };
}
