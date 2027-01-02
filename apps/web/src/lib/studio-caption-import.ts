import type { VideoPackV0Json } from './video-pack';
import { resolveVideoPackPlanResponse, type VideoPlanInterviewAnswers } from './video-pack-plan';

const MAX_BYTES = 512_000;
const MAX_CUES = 5_000;
const SOURCE_NOTE = 'User-supplied captions; not a live extraction or visual verification.';
const TIME = /^(?:(\d{1,2}):)?(\d{1,2}):([0-5]\d)(?:\s+(.*))?$/;

export function parseStudioCaptionText(input: string): { start_s: number; text: string }[] {
  if (input.length > MAX_BYTES || new TextEncoder().encode(input).length > MAX_BYTES)
    throw new Error('Transcript exceeds 512 KB.');
  const cues: { start_s: number; text: string }[] = [];
  const good = (value?: string) => Boolean(value?.trim());
  for (const raw of input.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = TIME.exec(line);
    if (!m) {
      if (cues.length === 0) throw new Error('Start with a timestamp, for example 0:15.');
      cues[cues.length - 1].text += (cues[cues.length - 1].text ? ' ' : '') + line;
      continue;
    }
    const start_s = Number(m[1] ?? 0) * 3600 + Number(m[2]) * 60 + Number(m[3]);
    const prev = cues.at(-1);
    if ((m[1] && Number(m[2]) > 59) || start_s >= 86_399 || (prev && (!good(prev.text) || prev.start_s >= start_s)))
      throw new Error('Use nonempty captions with timestamps in increasing order.');
    if (cues.length >= MAX_CUES) throw new Error('Transcript exceeds 5,000 cues.');
    cues.push({ start_s, text: m[4] ?? '' });
  }
  if (!good(cues.at(-1)?.text)) throw new Error('No usable timestamped captions.');
  return cues;
}

export async function planFromStudioCaptions(rawUrl: string, rawText: string, answers: VideoPlanInterviewAnswers) {
  if (rawUrl.length > 2048) throw new Error('Enter the source YouTube video URL.');
  let url: URL;
  try { url = new URL(rawUrl.trim()); }
  catch { throw new Error('Enter the source YouTube video URL.'); }
  const isShort = url.host === 'youtu.be';
  const ids = url.searchParams.getAll('v');
  const videoId = isShort ? url.pathname.slice(1) : ids[0];
  if (url.protocol !== 'https:' || url.username || url.password ||
      (!isShort && (!['youtube.com','www.youtube.com','m.youtube.com'].includes(url.host) || url.pathname !== '/watch' || ids.length !== 1)) ||
      !/^[A-Za-z0-9_-]{11}$/.test(videoId ?? '')) throw new Error('Enter a valid YouTube watch or share link.');
  const cues = parseStudioCaptionText(rawText);
  // The pasted format has cue starts, not measured speech ends. These are display bounds only.
  const segments = cues.map((cue, idx) => ({ ...cue, idx, end_s: cues[idx + 1]?.start_s ?? cue.start_s + 1 }));
  const source_url = 'https://www.youtube.com/watch?v=' + videoId;
  const hash = async (text: string) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))), n => n.toString(16).padStart(2, '0')).join('');
  const sourceHash = await hash(JSON.stringify({version:'v0',video_id:videoId}));
  const captionHash = await hash(JSON.stringify(cues));
  const pack: VideoPackV0Json = {
    version:'v0', id:'vp:v0:'+videoId, video_id:videoId, source_url,
    transcript:{language:null, full_text:cues.map(c=>c.text).join(' '), segments},
    keyframes:[], concepts:[], requirements:[], code_snippets:[], architecture:null, artifacts:[],
    stack:{tools:[]}, chapters:[], action_items:[], visual_context:null, metrics:{},
    provenance:{created_at:new Date().toISOString(),tool_versions:{videopack:'v0',caption_import:'1'},source_hash:sourceHash,notes:SOURCE_NOTE},
  };
  const plan = resolveVideoPackPlanResponse({query:'Build a plan from this video', planInterview:answers, pack});
  if (!plan || plan.requiresInterview) throw new Error('Complete all five planning fields.');
  return { videoId, captionHash, cues, note:SOURCE_NOTE, answer:plan.answer
    .replace(/\[transcript (\d+)s\]/g, '[$1s](' + source_url + '&t=$1s)') };
}
