import { canonicalYouTubeSource, resolveYouTubeSourceId } from '@/lib/video-source-identity';
import { createHash } from 'node:crypto';
import { reasonEnvelope, reasonEnvelopeJson } from '@/lib/api-reason-envelope';
import { canonicalReviewContent, invalidGroundedSpec, parseGroundedSpec, sourceForGroundedSpec, type GroundedSpecRecord } from '@/lib/grounded-build-spec';
import { start } from 'workflow/api';
import { NextResponse } from 'next/server';
import { resolveVideoUrl } from '@/lib/video-url-request';
import { isIsolatedVideoPreviewConfigured } from '@/lib/billing/redis-credentials';
import { withWorldVercelFetch } from '@/lib/world-vercel-fetch';
import { videoPackExtractionWorkflow } from '@/workflows/video-pack-extraction';
import {
  VIDEO_PACK_EXTRACT_PIPELINE_VERSION,
  hostedExtractReasonFromDetail,
} from '@/lib/video-pack-extract-reason';
import {
  emptyPackFormation,
  type VideoPackActionItem,
  type VideoPackArchitecture,
  type VideoPackArtifact,
  type VideoPackChapter,
  type VideoPackStack,
} from '@/lib/video-pack-types';
import {
  assertDurableVideoPackStorageConfigured,
  claimPackProcessing,
  getPackRecordWithMeta,
  getVideoPackRedisForServer,
  isProcessingStale,
  putPackRecord,
  VideoPackIdentityConflictError,
  type VideoPackRecord,
} from '@/lib/video-pack-store';
import { applyKeyframeImageHonesty } from '@/lib/keyframe-image-path';
import { hydrateKeyframeImages } from '@/lib/keyframe-frame-capture';
import {
  VideoPackExtractError,
  extractVideoPackSpec,
  type ExtractedVideoPackSpec,
} from '@/lib/video-pack-extractor';
import { VIDEO_PACK_VIDEO_MODEL } from '@/lib/video-pack-shard-planner';
import {
  admitVideoPackExtraction,
  secondsUntilUtcReset,
  type VideoPackAdmission,
} from '@/lib/billing/video-pack-admission';

export {
  VIDEO_PACK_EXTRACT_PIPELINE_VERSION,
} from '@/lib/video-pack-extract-reason';

export const IDENTITY_VERSION = 'v0' as const;

/** Bump when stored packs must re-extract (e.g. Cut B1 chapters + action_items). */
export const VIDEO_PACK_STRUCTURE_SCHEMA_VERSION = 'b1-structured-v1' as const;

export {
  KEYFRAME_IMAGES_OK,
  KEYFRAME_IMAGES_OK_NOTE,
  KEYFRAME_IMAGES_OK_STILLS_NOTE,
  KEYFRAME_IMAGES_OK_STORYBOARD_NOTE,
  KEYFRAME_IMAGES_PARTIAL,
  KEYFRAME_IMAGES_PARTIAL_NOTE,
  applyKeyframeImageHonesty,
  applyKeyframeImageSourceNotes,
  sanitizeKeyframeImagePath,
} from '@/lib/keyframe-image-path';

export const GOLDEN_IDENTITY_HASHES = {
  'auJzb1D-fag': '2778c5fc08a1b7f19fe0a83bca959e24ecf20040c3cc1a3b6edd244d68c5e4ea',
  'jNQXAC9IVRw': '97150a5c21eef3d12a4543ce2108ca28fd6f829db1da120d7e75655ab471f97d',
} as const;

export interface VideoPackProvenance {
  created_at: string;
  tool_versions: Record<string, string>;
  source_hash: string;
  notes: string;
}

export interface VideoPackTranscriptSegment {
  idx: number;
  start_s: number;
  end_s: number;
  text: string;
}

export interface VideoPackKeyframe {
  t_s: number;
  image_path?: string | null;
  desc?: string | null;
}

export interface VideoPackRequirement {
  id: string;
  title: string;
  detail?: string | null;
  priority?: string | null;
  tags?: string[];
}

export interface VideoPackCodeSnippet {
  path_hint?: string | null;
  lang?: string | null;
  content: string;
}

export interface VideoPackVisualElement {
  timestamp: number;
  element_type: string;
  content: string;
  confidence?: number;
  frame_path?: string | null;
}

export interface VideoPackVisualContext {
  visual_elements: VideoPackVisualElement[];
  summary?: string | null;
  frame_analysis_count?: number;
  processing_timestamp?: string | null;
}

export interface VideoPackV0Json {
  grounded_spec?: GroundedSpecRecord;
  version: typeof IDENTITY_VERSION;
  id: string;
  video_id: string;
  source_url: string;
  transcript: {
    language: string | null;
    full_text: string;
    segments: VideoPackTranscriptSegment[];
  };
  keyframes: VideoPackKeyframe[];
  concepts: string[];
  requirements: VideoPackRequirement[];
  code_snippets: VideoPackCodeSnippet[];
  architecture: VideoPackArchitecture | null;
  artifacts: VideoPackArtifact[];
  stack: VideoPackStack;
  chapters: VideoPackChapter[];
  action_items: VideoPackActionItem[];
  visual_context: VideoPackVisualContext | null;
  metrics: Record<string, number | string>;
  provenance: VideoPackProvenance;
}

export function identityPayload(videoId: string, version: string = IDENTITY_VERSION) {
  return { version, video_id: videoId };
}

export function canonicalIdentityJson(videoId: string, version: string = IDENTITY_VERSION): string {
  const payload = identityPayload(videoId, version);
  const sorted: Record<string, string> = {};
  for (const key of Object.keys(payload).sort()) {
    sorted[key] = payload[key as keyof typeof payload];
  }
  return JSON.stringify(sorted);
}

export function identityHash(videoId: string, version: string = IDENTITY_VERSION): string {
  return createHash('sha256').update(canonicalIdentityJson(videoId, version)).digest('hex');
}

export const resolveYouTubeVideoId = resolveYouTubeSourceId;

export function buildIdentityPack(videoId: string, sourceUrl?: string, createdAt?: string): VideoPackV0Json {
  const source_url = canonicalYouTubeSource(videoId, sourceUrl);
  return {
    version: IDENTITY_VERSION,
    id: `vp:${IDENTITY_VERSION}:${videoId}`,
    video_id: videoId,
    source_url,
    transcript: { language: null, full_text: `cite:youtube:${videoId}`, segments: [] },
    keyframes: [],
    concepts: [],
    requirements: [],
    code_snippets: [],
    architecture: null,
    artifacts: [],
    stack: { tools: [] },
    chapters: [],
    action_items: [],
    visual_context: null,
    metrics: {},
    provenance: {
      created_at: createdAt ?? new Date().toISOString(),
      tool_versions: { videopack: IDENTITY_VERSION },
      source_hash: identityHash(videoId),
      notes: 'Identity pack. Content extract is a later step.',
    },
  };
}

const SPEC_JSON_SALVAGE_NOTE =
  'Gemini spec JSON was truncated; salvage kept the verified prefix only (no invented tail fields).';

export function applyExtractedSpec(
  identity: VideoPackV0Json,
  spec: ExtractedVideoPackSpec,
): VideoPackV0Json {
  const salvaged = spec.spec_json_salvaged === true;
  const pack = applyKeyframeImageHonesty({
    ...identity,
    metrics: {
      ...identity.metrics,
      ...(salvaged ? { spec_json_salvaged: 1 } : {}),
      ...(spec.caption_outcome ? { caption_outcome: spec.caption_outcome } : {}),
    },
    transcript: spec.transcript,
    keyframes: spec.keyframes,
    concepts: spec.concepts,
    requirements: spec.requirements,
    code_snippets: spec.code_snippets,
    architecture: spec.architecture ?? emptyPackFormation().architecture,
    artifacts: spec.artifacts ?? emptyPackFormation().artifacts,
    stack: spec.stack ?? emptyPackFormation().stack,
    chapters: spec.chapters ?? emptyPackFormation().chapters,
    action_items: spec.action_items ?? emptyPackFormation().action_items,
    visual_context: spec.visual_context,
    provenance: {
      ...identity.provenance,
      tool_versions: {
        ...identity.provenance.tool_versions,
        extractor: VIDEO_PACK_VIDEO_MODEL,
        pack_structure: VIDEO_PACK_STRUCTURE_SCHEMA_VERSION,
        extract_pipeline: VIDEO_PACK_EXTRACT_PIPELINE_VERSION,
      },
      notes: salvaged
        ? `Identity pack plus Gemini 3.8 Flash spec extract via direct Interactions shards. ${SPEC_JSON_SALVAGE_NOTE}`
        : 'Identity pack plus Gemini 3.8 Flash spec extract via direct Interactions shards.',
    },
  });
  if (!spec.grounded_spec) return pack;
  if (spec.grounded_spec.status !== 'available') return { ...pack, grounded_spec: spec.grounded_spec };
  const source = sourceForGroundedSpec(pack);
  const checked = parseGroundedSpec(spec.grounded_spec.spec, pack, pack.video_id);
  if (!source || !checked || checked.status !== 'available') return {
    ...pack, grounded_spec: checked && checked.status !== 'available' ? checked : invalidGroundedSpec('Source identity is not valid for this specification.'),
  };
  const bound = { ...checked.spec, source };
  return { ...pack, grounded_spec: {
    status: 'available', spec: bound,
    contentHash: createHash('sha256').update(canonicalReviewContent(bound, pack)).digest('hex'),
  } };
}

export function isIdentityOnlyPack(pack: VideoPackV0Json): boolean {
  return pack.transcript.full_text === `cite:youtube:${pack.video_id}`;
}

/** True when a ready extracted pack predates the current structured schema (pre-B1 cache). */
export function packNeedsStructuredRefresh(pack: VideoPackV0Json): boolean {
  if (isIdentityOnlyPack(pack)) return false;
  const marked = pack.provenance.tool_versions?.pack_structure;
  return marked !== VIDEO_PACK_STRUCTURE_SCHEMA_VERSION;
}

/** True when a ready pack predates the current Gateway retry/salvage pipeline (C1). */
export function packNeedsExtractPipelineRefresh(pack: VideoPackV0Json): boolean {
  if (isIdentityOnlyPack(pack)) return false;
  const marked = pack.provenance.tool_versions?.extract_pipeline;
  return marked !== VIDEO_PACK_EXTRACT_PIPELINE_VERSION;
}

export function packNeedsReextractOnPost(pack: VideoPackV0Json): boolean {
  return packNeedsStructuredRefresh(pack) || packNeedsExtractPipelineRefresh(pack);
}

const SOURCE_HASH = /^[a-f0-9]{64}$/;

type StartVideoPackExtraction = (identity: VideoPackV0Json) => Promise<void>;

async function startDurableVideoPackExtraction(identity: VideoPackV0Json): Promise<void> {
  await withWorldVercelFetch(async () => {
    await start(videoPackExtractionWorkflow, [identity]);
  });
}

let startVideoPackExtraction: StartVideoPackExtraction = startDurableVideoPackExtraction;

export function setVideoPackWorkflowStarterForTests(
  starter: StartVideoPackExtraction | null,
): void {
  startVideoPackExtraction = starter ?? startDurableVideoPackExtraction;
}

/** @deprecated Use setVideoPackWorkflowStarterForTests in new tests. */
export function setVideoPackSchedulerForTests(schedule: ((work: Promise<unknown>) => void) | null): void {
  setVideoPackWorkflowStarterForTests(
    schedule
      ? async (identity) => { schedule(persistVideoPackExtraction(identity)); }
      : null,
  );
}

function missingIdentityResponse(gaps: readonly string[]): NextResponse {
  const listed = gaps.join(', ');
  const verb = gaps.length === 1 ? 'is' : 'are';
  return NextResponse.json(
    {
      status: 'error',
      error: `Video pack verification failed: ${listed} ${verb} required.`,
    },
    { status: 500 },
  );
}

function processingEnvelope(identity: {
  id: string;
  video_id: string;
  source_url: string;
  source_hash: string;
}) {
  return {
    status: 'processing' as const,
    data: {
      version: IDENTITY_VERSION,
      id: identity.id,
      video_id: identity.video_id,
      source_url: identity.source_url,
      provenance: { source_hash: identity.source_hash },
    },
  };
}

async function recordToResponse(record: VideoPackRecord): Promise<NextResponse> {
  const videoId = record.state === 'ready' ? record.pack.video_id : record.video_id;
  const source = record.state === 'ready' ? record.pack.source_url : record.source_url;
  if (resolveYouTubeVideoId(videoId) !== videoId || source !== canonicalYouTubeSource(videoId)) {
    return NextResponse.json({ status: 'error', error: 'Stored pack source identity requires review' }, { status: 409 });
  }
  switch (record.state) {
    case 'ready':
      if (isIdentityOnlyPack(record.pack)) {
        return NextResponse.json(
          { status: 'error', error: 'Gemini 3.8 Flash returned no extracted spec content.' },
          { status: 503 },
        );
      }
      const hydrated = await hydrateKeyframeImages(record.pack);
      if (JSON.stringify(hydrated.keyframes) !== JSON.stringify(record.pack.keyframes)) {
        await putPackRecord({ state: 'ready', pack: hydrated });
      }
      return NextResponse.json({ status: 'success', data: applyKeyframeImageHonesty(hydrated) });
    case 'processing':
      return NextResponse.json(
        processingEnvelope({
          id: record.id,
          video_id: record.video_id,
          source_url: record.source_url,
          source_hash: record.source_hash,
        }),
        { status: 202 },
      );
    case 'error': {
      const reason_code = hostedExtractReasonFromDetail(record.error);
      return NextResponse.json(
        reasonEnvelopeJson(reasonEnvelope(false, reason_code, record.error), {
          status: 'error',
        }),
        { status: 200 },
      );
    }
    default: {
      const _exhaustive: never = record;
      return NextResponse.json(
        { status: 'error', error: `Unhandled pack state: ${JSON.stringify(_exhaustive)}` },
        { status: 500 },
      );
    }
  }
}

function resolveIdentityFromFields(
  rawId: unknown,
  url: string,
): { identity: VideoPackV0Json } | NextResponse {
  const fromField = typeof rawId === 'string' ? resolveYouTubeVideoId(rawId) : null;
  const videoId = fromField || (url ? resolveYouTubeVideoId(url) : null);
  if (!videoId) {
    return NextResponse.json(
      { status: 'error', error: 'A YouTube URL or video id is required' },
      { status: 400 },
    );
  }
  if (url && resolveYouTubeVideoId(url) !== videoId) {
    return NextResponse.json(
      { status: 'error', error: 'YouTube source does not match video identity' },
      { status: 400 },
    );
  }
  const identity = buildIdentityPack(videoId, url || undefined);
  const gaps: string[] = [];
  if (!identity.source_url.startsWith('http')) gaps.push('source_url');
  if (!identity.provenance.source_hash) gaps.push('source_hash');
  if (gaps.length > 0) {
    return missingIdentityResponse(gaps);
  }
  return { identity };
}

class PreviewVideoBudgetError extends Error {
  constructor(message: string, readonly status: 403 | 503) {
    super(message);
  }
}

const PREVIEW_ATTEMPT_USED = 'This preview has already used its one video attempt.';

/** Off by default and never enabled in production, even if the setting leaks there. */
function previewVideoBudgetKey(videoId: string): string | null {
  if (!isIsolatedVideoPreviewConfigured()) return null;
  const selected = process.env.UVAI_PREVIEW_SINGLE_VIDEO_ID ?? '';
  const deployment = process.env.VERCEL_URL;
  if (!/^[A-Za-z0-9_-]{11}$/.test(selected) ||
      !deployment || !/^[a-z0-9-]+\.vercel\.app$/i.test(deployment)) {
    throw new PreviewVideoBudgetError('Preview video budget is misconfigured.', 503);
  }
  if (selected !== videoId) {
    throw new PreviewVideoBudgetError('Only the selected video is enabled for this preview test.', 403);
  }
  return `uvai:video-pack:preview-attempt:v1:${deployment}:${videoId}`;
}

async function requirePreviewBudgetStore() {
  const redis = await getVideoPackRedisForServer();
  if (!redis) throw new PreviewVideoBudgetError('Preview video budget store is unavailable.', 503);
  return redis;
}

export async function persistVideoPackExtraction(identity: VideoPackV0Json): Promise<{ state: 'ready' | 'error' }> {
  try {
    const previewBudget = previewVideoBudgetKey(identity.video_id);
    if (previewBudget) {
      // Persist before calling the provider: a replay cannot reclaim the slot.
      const reservation = await (await requirePreviewBudgetStore()).set(previewBudget, 'spent', { nx: true });
      // Preserve any visible record from the first attempt, including a ready pack.
      if (reservation === null) return { state: 'error' };
      if (reservation !== 'OK') {
        throw new PreviewVideoBudgetError('Preview attempt was not durably reserved.', 503);
      }
    }
    const input = { sourceUrl: identity.source_url, videoId: identity.video_id };
    const spec = previewBudget
      ? await extractVideoPackSpec(input, { maxModelDispatches: 1 })
      : await extractVideoPackSpec(input);
    const pack = await hydrateKeyframeImages(applyExtractedSpec(identity, spec));
    if (isIdentityOnlyPack(pack)) {
      await putPackRecord({
        state: 'error',
        video_id: identity.video_id,
        source_url: identity.source_url,
        source_hash: identity.provenance.source_hash,
        id: identity.id,
        error: 'Gemini 3.8 Flash returned no extracted spec content.',
        failed_at: new Date().toISOString(),
      });
      return { state: 'error' };
    }
    await putPackRecord({ state: 'ready', pack });
    // Indexing can make a separate paid embeddings request.
    if (previewBudget) return { state: 'ready' };
    // Ancillary: index the ready pack for cross-video search. Honest skip
    // when search is unconfigured; never fails the pack run.
    try {
      const { indexVideoPack } = await import('@/lib/search-indexer');
      await indexVideoPack(pack);
    } catch (error) {
      console.warn(
        '[video-pack] search indexing failed (non-fatal):',
        error instanceof Error ? error.message : error,
      );
    }
    return { state: 'ready' };
  } catch (error) {
    const message =
      error instanceof VideoPackExtractError
        ? error.message
        : error instanceof Error
          ? error.message
          : 'Video pack spec extract failed.';
    console.error('[video-pack] spec extract failed:', message);
    await putPackRecord({
      state: 'error',
      video_id: identity.video_id,
      source_url: identity.source_url,
      source_hash: identity.provenance.source_hash,
      id: identity.id,
      error: message,
      failed_at: new Date().toISOString(),
    });
    return { state: 'error' };
  }
}

type AdmittedVideoPack = Extract<VideoPackAdmission, { allowed: true }>;

/** Machine-readable start receipt (#2214). Requester is a digest, never an email. */
function emitStartReceipt(
  admission: AdmittedVideoPack,
  identity: VideoPackV0Json,
  outcome: 'started' | 'start_failed',
): void {
  console.info(
    JSON.stringify({
      scope: 'video-pack-admission',
      event: 'extraction_start_receipt',
      outcome,
      requester: admission.requester,
      plan: admission.plan,
      quota_day: admission.day,
      quota: admission.quota,
      video_id: identity.video_id,
      source_url: identity.source_url,
      source_hash: identity.provenance.source_hash,
      extract_pipeline: VIDEO_PACK_EXTRACT_PIPELINE_VERSION,
      at: new Date().toISOString(),
    }),
  );
}

function admissionDeniedResponse(
  admission: Extract<VideoPackAdmission, { allowed: false }>,
): NextResponse {
  console.info(
    JSON.stringify({
      scope: 'video-pack-admission',
      event: 'extraction_denied',
      reason: admission.reason,
      requester: admission.requester,
      plan: admission.plan,
      quota: admission.quota ?? null,
    }),
  );
  if (admission.reason === 'quota_store_unavailable') {
    return NextResponse.json(
      { status: 'error', error: 'Video pack extraction quota is unavailable; no extraction was started.' },
      { status: 503 },
    );
  }
  const headers = { 'Retry-After': String(secondsUntilUtcReset()) };
  if (admission.reason === 'global_quota') {
    return NextResponse.json(
      { status: 'error', error: 'Daily Video Pack extraction capacity is exhausted. Try again tomorrow.', reason: 'global_quota' },
      { status: 429, headers },
    );
  }
  return NextResponse.json(
    {
      status: 'error',
      error:
        admission.plan === 'pro'
          ? 'Daily Video Pack extraction limit reached.'
          : 'Free Video Pack extraction limit reached. Sign in or upgrade to Pro for more.',
      reason: 'subject_quota',
      plan: admission.plan,
      upgradeRequired: admission.plan !== 'pro',
      quota: admission.quota,
    },
    { status: admission.status, headers },
  );
}

function ensureBillableHeader(response: Response, fallback: '0' | '1'): Response {
  if (!response.headers.has('x-billable-requests')) {
    response.headers.set('x-billable-requests', fallback);
  }
  return response;
}

async function handleIdentityPackPostInner(request: Request): Promise<Response> {
  let body: Record<string, unknown> | null = null;
  try {
    const parsed: unknown = await request.json();
    body = parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return NextResponse.json({ status: 'error', error: 'Invalid request body' }, { status: 400 });
  }

  const resolved = resolveIdentityFromFields(body?.video_id ?? body?.videoId, resolveVideoUrl(body));
  if (resolved instanceof NextResponse) {
    return resolved;
  }
  const { identity } = resolved;
  const sourceHash = identity.provenance.source_hash;
  let previewBudget: string | null;
  try {
    previewBudget = previewVideoBudgetKey(identity.video_id);
  } catch (error) {
    if (!(error instanceof PreviewVideoBudgetError)) throw error;
    return NextResponse.json({ status: 'error', error: error.message }, { status: error.status });
  }

  const existingLookup = await getPackRecordWithMeta(sourceHash);
  if (existingLookup.outcome === 'identity_conflict') {
    return NextResponse.json(
      { status: 'error', error: 'Stored pack source identity requires review' },
      { status: 409 },
    );
  }
  if (existingLookup.outcome === 'store_error') {
    return NextResponse.json(
      { status: 'error', error: 'Video pack store read failed; no extraction was started.' },
      { status: 503 },
    );
  }
  const existing = existingLookup.outcome === 'hit' ? existingLookup.record : null;
  const existingVideoId = existing?.state === 'ready' ? existing.pack.video_id : existing?.video_id;
  const existingSource = existing?.state === 'ready' ? existing.pack.source_url : existing?.source_url;
  if (existing && (existingVideoId !== identity.video_id || existingSource !== identity.source_url)) {
    return NextResponse.json(
      { status: 'error', error: 'Stored pack source identity requires review' },
      { status: 409 },
    );
  }
  const reclaimReady =
    existing?.state === 'ready' && packNeedsReextractOnPost(existing.pack);
  if (existing?.state === 'ready' && !isIdentityOnlyPack(existing.pack) && !reclaimReady) {
    return recordToResponse(existing);
  }
  if (existing?.state === 'processing' && !isProcessingStale(existing)) {
    return recordToResponse(existing);
  }
  if (existing?.state === 'error') {
    // A new POST retries after a visible failure; GET keeps serving the error.
  }

  if (previewBudget) {
    try {
      if (await (await requirePreviewBudgetStore()).get(previewBudget) !== null) {
        return NextResponse.json({ status: 'error', error: PREVIEW_ATTEMPT_USED }, { status: 409 });
      }
    } catch (error) {
      console.error('[video-pack] preview budget lookup failed:', error);
      return NextResponse.json({ status: 'error', error: 'Preview video budget is unavailable.' }, { status: 503 });
    }
  }

  // #2214: admission before any claim or paid work. Cache hits above stay free.
  let admission: VideoPackAdmission;
  try {
    assertDurableVideoPackStorageConfigured();
    admission = await admitVideoPackExtraction(request);
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Video pack admission failed.';
    return NextResponse.json({ status: 'error', error: message }, { status: 503 });
  }
  if (!admission.allowed) {
    return admissionDeniedResponse(admission);
  }

  let claimed: Awaited<ReturnType<typeof claimPackProcessing>>;
  try {
    claimed = await claimPackProcessing(
      {
        video_id: identity.video_id,
        source_url: identity.source_url,
        source_hash: sourceHash,
        id: identity.id,
      },
      new Date(),
      { reclaimReady: reclaimReady },
    );
  } catch (error) {
    await admission.release();
    if (error instanceof VideoPackIdentityConflictError) {
      return NextResponse.json(
        { status: 'error', error: error.message },
        { status: 409 },
      );
    }
    const message = error instanceof Error ? error.message : 'Video pack claim failed.';
    return NextResponse.json({ status: 'error', error: message }, { status: 503 });
  }
  if (claimed !== 'claimed') {
    // Another request owns this video's work; this one starts nothing paid.
    await admission.release();
    return recordToResponse(claimed);
  }

  try {
    await startVideoPackExtraction(identity);
    emitStartReceipt(admission, identity, 'started');
  } catch (error) {
    await admission.release();
    emitStartReceipt(admission, identity, 'start_failed');
    const message = error instanceof Error ? error.message : 'Unable to start Video Pack extraction.';
    console.error('[video-pack] durable workflow start failed:', message);
    await putPackRecord({
      state: 'error',
      video_id: identity.video_id,
      source_url: identity.source_url,
      source_hash: sourceHash,
      id: identity.id,
      error: message,
      failed_at: new Date().toISOString(),
    });
    return NextResponse.json({ status: 'error', error: message }, { status: 503 });
  }

  return NextResponse.json(
    processingEnvelope({
      id: identity.id,
      video_id: identity.video_id,
      source_url: identity.source_url,
      source_hash: sourceHash,
    }),
    { status: 202, headers: { 'x-billable-requests': '1' } },
  );
}

/** Pack POST. A newly started Gemini extraction is `x-billable-requests: 1`. Cache hits and denials are 0. */
export async function handleIdentityPackPost(request: Request): Promise<Response> {
  return ensureBillableHeader(await handleIdentityPackPostInner(request), '0');
}

async function handleIdentityPackGetInner(request: Request): Promise<Response> {
  const url = new URL(request.url);
  const sourceHash = url.searchParams.get('source_hash')?.trim() ?? '';
  const rawId = url.searchParams.get('video_id') ?? url.searchParams.get('videoId');
  const rawUrl =
    url.searchParams.get('url') ??
    url.searchParams.get('youtubeUrl') ??
    url.searchParams.get('video_url') ??
    url.searchParams.get('videoUrl') ??
    '';

  if (sourceHash) {
    if (!SOURCE_HASH.test(sourceHash)) {
      return NextResponse.json(
        { status: 'error', error: 'source_hash must be a 64-character hex digest' },
        { status: 400 },
      );
    }
    const lookup = await getPackRecordWithMeta(sourceHash);
    if (lookup.outcome === 'identity_conflict') {
      return NextResponse.json(
        { status: 'error', error: 'Stored pack source identity requires review' },
        { status: 409 },
      );
    }
    if (lookup.outcome === 'store_error') {
      return NextResponse.json(
        { status: 'error', error: 'Video pack store read failed.' },
        { status: 503 },
      );
    }
    if (lookup.outcome === 'miss') {
      return NextResponse.json({ status: 'error', error: 'Video pack not found' }, { status: 404 });
    }
    return recordToResponse(lookup.record);
  }

  const resolved = resolveIdentityFromFields(rawId, rawUrl);
  if (resolved instanceof NextResponse) {
    return resolved;
  }
  const lookup = await getPackRecordWithMeta(resolved.identity.provenance.source_hash);
  if (lookup.outcome === 'identity_conflict') {
    return NextResponse.json(
      { status: 'error', error: 'Stored pack source identity requires review' },
      { status: 409 },
    );
  }
  if (lookup.outcome === 'store_error') {
    return NextResponse.json(
      { status: 'error', error: 'Video pack store read failed.' },
      { status: 503 },
    );
  }
  if (lookup.outcome === 'miss') {
    return NextResponse.json({ status: 'error', error: 'Video pack not found' }, { status: 404 });
  }
  return recordToResponse(lookup.record);
}

/** Pack GET never starts extraction. */
export async function handleIdentityPackGet(request: Request): Promise<Response> {
  return ensureBillableHeader(await handleIdentityPackGetInner(request), '0');
}
