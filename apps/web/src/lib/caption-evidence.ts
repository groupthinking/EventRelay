import 'server-only';

import { fetchYouTubeCaptions } from '@/lib/youtube-captions';
import {
  fetchSupadataNativeTranscript,
  SUPADATA_NATIVE_SOURCE,
} from '@/lib/supadata-transcript';

export interface CaptionEvidence {
  transcript: string;
  segments: { start: number; duration: number; text: string }[];
  source: string;
  billableRequests: number;
}

/**
 * Watch-page captions first. Supadata native runs only after that miss,
 * and only when SUPADATA_API_KEY is set. AI transcript generation stays off.
 */
export async function fetchCaptionEvidence(
  url: string,
  language = 'en',
): Promise<CaptionEvidence | null> {
  const direct = await fetchYouTubeCaptions(url, language);
  if (direct) {
    return { ...direct, billableRequests: 0 };
  }
  const native = await fetchSupadataNativeTranscript(url, language);
  if (!native) return null;
  return {
    transcript: native.transcript,
    segments: native.segments,
    source: SUPADATA_NATIVE_SOURCE,
    billableRequests: native.billableRequests,
  };
}
