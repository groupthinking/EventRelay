'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Download, Play } from 'lucide-react';
import { parseTimestampToSeconds, extractYouTubeId } from '@/lib/timestamp';
import {
  applyPackStackChecks,
  compileLinkedSop,
  refreshLinkedSopCatalogEntities,
  type LinkedSop,
} from '@/lib/linked-sop';
import {
  deployHoldReason,
  pickOfficialTemplate,
  stackCheckStatus,
  stackCheckStatusLabel,
  studioStackCheckView,
  type PickOfficialTemplateOptions,
} from '@/lib/official-templates';
import {
  addCapabilityPack,
  compileCapabilityPackManifest,
} from '@/lib/capability-packs';
import { clsx } from 'clsx';
import Nav from '@/components/Nav';
import { StudioAuthNavLink } from '@/components/StudioAuthNavLink';
import { ANALYSIS_STOPPED_MESSAGE, dashboardPersistenceSucceeded, useDashboardStore, type Video } from '@/store/dashboard-store';
import GroundedSpecReview from '@/components/GroundedSpecReview';
import {
  actionsFromStudioRun,
  buildStudioShipPackage,
  downloadScaffoldPackage,
  safeProjectName,
} from '@/lib/action-surface';
import {
  startStudioDeploy,
} from '@/lib/studio-workflow';
import {
  studioCanExport,
  studioCanRetryTranscript,
  studioDeployButtonLabel,
  studioDeployEnabledHint,
  studioDeployOutcomeMessage,
  studioEventsEmptyMessage,
  studioExportFilename,
  studioExportProRequiredToast,
  studioExportToastMessage,
  studioInvalidHandoffMessage,
  studioPackCitation,
  studioPackExtractedEvents,
  studioPackFormation,
  studioPackIdentity,
  studioResolveAutoSelectedPackId,
  studioPasteOutcomeMessage,
  studioPlayerOverlay,
  studioPlayerPhase,
  studioRunQuality,
  studioShipCta,
  studioStatusMessage,
  studioTranscriptEtaLabel,
  studioTranscriptStage,
} from '@/lib/studio-pipeline-status';
import { useYouTubePlayer } from '@/lib/use-youtube-player';
import {
  applyStudioQueryAutoStart,
  resetStudioQueryAutoStart,
  resolveStudioHandoff,
  studioQueryFromSearchParams,
} from '@/lib/studio-handoff';
import {
  evaluateStudioDeployTransition,
  studioDeployAttemptTransitionId,
  studioGateReceiptView,
  type StudioGateReceiptView,
} from '@/lib/gate-transition';
import { CANONICAL_STUDIO_PATH } from '@/lib/auth-paths';
import StudioIdeShell from '@/components/studio/StudioIdeShell';
import StudioIdeChat from '@/components/studio/StudioIdeChat';
import StudioIdeOutput, { type OutputSection } from '@/components/studio/StudioIdeOutput';
import StudioGateReceiptCard from '@/components/studio/StudioGateReceiptCard';
import StudioPackTimeline from '@/components/studio/StudioPackTimeline';
import { studioPackTimelineCanSeek } from '@/lib/studio-pack-timeline';
import {
  studioOutputSectionForActivity,
  type StudioActivityMode,
} from '@/lib/studio-ia-modes';
import {
  registerStudioWebMcpTools,
  type StudioWebMcpPackSnapshot,
} from '@/lib/webmcp-studio-tools';
import {
  SAMPLE_CAPTURED_AT,
  SAMPLE_LABEL,
  SAMPLE_WATCH_URL,
  loadSamplePack,
  replaySamplePack,
} from '@/lib/sample-pack';

const FIXTURE = 'https://www.youtube.com/watch?v=auJzb1D-fag';

function getYouTubeId(url: string) {
  return extractYouTubeId(url) || '';
}

function safeYouTubeWatchHref(rawId: string): string | null {
  const match = /^[A-Za-z0-9_-]{6,20}$/.exec(rawId);
  if (!match) return null;
  const watchUrl = new URL('https://www.youtube.com/watch');
  watchUrl.searchParams.set('v', match[0]);
  return watchUrl.toString();
}

function formatSavedVideoLabel(video: Video): string {
  const raw = video.title?.trim() ?? '';
  const vid = getYouTubeId(video.videoPack?.sourceUrl || video.url || '');
  const fallback = vid ? `YouTube · ${vid}` : 'Saved video';
  if (
    !raw ||
    /^analyzing:\s*/i.test(raw) ||
    /^analysis\s+(?:blocked|stopped)\b/i.test(raw) ||
    /^https?:\/\//i.test(raw)
  ) {
    return fallback;
  }
  return raw;
}

function countLabel(count: number, singular: string, plural = `${singular}s`): string {
  return `${count.toLocaleString()} ${count === 1 ? singular : plural}`;
}

export default function OneLoopStudio() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState('');
  const runAbortRef = useRef<AbortController | null>(null);
  const sampleAbortRef = useRef<AbortController | null>(null);
  const sampleStartedRef = useRef(false);
  const [sampleRunning, setSampleRunning] = useState(false);
  const [deployBusy, setDeployBusy] = useState(false);
  const [gateReceipt, setGateReceipt] = useState<StudioGateReceiptView | null>(null);
  const completedChecks: string[] = [];
  const [forceAddedPackIds, setForceAddedPackIds] = useState<string[]>([]);
  const [preferDirectEmbed, setPreferDirectEmbed] = useState(false);
  const [activityMode, setActivityMode] = useState<StudioActivityMode>('video');
  const [quoteSignal, setQuoteSignal] = useState<{ text: string; timestampSec?: number; nonce: number } | null>(null);
  const [outputSection, setOutputSection] = useState<OutputSection>('tasks');
  const [exportToast, setExportToast] = useState<{ tone: 'success' | 'error'; text: string } | null>(
    null,
  );
  const autoStartedKey = useRef<string | null>(null);
  const autoSelectedPackRef = useRef(false);
  const skipMessageResetForIdRef = useRef<string | null>(null);

  const processVideo = useDashboardStore((s) => s.processVideo);
  const addVideo = useDashboardStore((s) => s.addVideo);
  const removeVideo = useDashboardStore((s) => s.removeVideo);
  const selectVideo = useDashboardStore((s) => s.selectVideo);
  const updateVideo = useDashboardStore((s) => s.updateVideo);
  const selectedVideoId = useDashboardStore((s) => s.selectedVideoId);
  const videos = useDashboardStore((s) => s.videos);
  const selected = videos.find((v) => v.id === selectedVideoId);
  const packFormation = useMemo(
    () => studioPackFormation(selected?.videoPack),
    [selected?.videoPack],
  );
  const linkedSop: LinkedSop | null = useMemo(() => {
    const packTools = packFormation.tools;
    const insightActions = (selected?.insights?.actions || []).flatMap((action) => {
      if (typeof action === 'string') {
        return action.trim() ? [{ title: action.trim() }] : [];
      }
      return action.title?.trim()
        ? [{ title: action.title, description: action.description, category: action.category }]
        : [];
    });
    const evidence = {
      transcript: selected?.transcript,
      events: (selected?.events || []).map((event) => ({
        timestamp: parseTimestampToSeconds(event.timestamp) ?? undefined,
        label: event.title,
        description: event.description,
      })),
      actions: insightActions,
      topics: selected?.insights?.topics,
    };
    if (selected?.insights?.linkedSop) {
      // Refresh catalog-derived entities for saved runs (new X/XDK entries, etc.)
      // while preserving stored SOP steps.
      return applyPackStackChecks(
        refreshLinkedSopCatalogEntities(selected.insights.linkedSop, evidence),
        packTools,
      );
    }
    if (!selected?.transcript && !(selected?.events?.length) && packTools.length === 0) return null;
    return applyPackStackChecks(compileLinkedSop({ ...evidence, packTools }), packTools);
  }, [selected, packFormation.tools]);
  const stackChecks = packFormation.checks;
  const capabilityPackManifest = useMemo(
    () => compileCapabilityPackManifest(linkedSop, forceAddedPackIds),
    [linkedSop, forceAddedPackIds],
  );
  const templateOptions: PickOfficialTemplateOptions = useMemo(() => {
    const preferredStack =
      capabilityPackManifest.generatorFamily === 'xdk'
        ? 'x'
        : null;
    return {
      preferredStack,
      extraStacks: capabilityPackManifest.activated.flatMap((pack) => pack.triggerStacks),
    };
  }, [capabilityPackManifest]);

  useEffect(() => {
    setForceAddedPackIds([]);
  }, [selectedVideoId]);

  useEffect(() => {
    setGateReceipt(null);
    setExportToast(null);
    setPreferDirectEmbed(false);
    if (skipMessageResetForIdRef.current === selectedVideoId) {
      skipMessageResetForIdRef.current = null;
    } else if (!runAbortRef.current) {
      setMessage('');
    }
  }, [selectedVideoId]);

  useEffect(() => {
    if (!exportToast) return;
    const timer = window.setTimeout(() => setExportToast(null), 4000);
    return () => window.clearTimeout(timer);
  }, [exportToast]);

  const holdReason = deployHoldReason(linkedSop, completedChecks, 'anonymous', {
    activatedHoldStacks: capabilityPackManifest.holdStacks,
  });
  const officialTemplate = pickOfficialTemplate(linkedSop, templateOptions);
  const stackCheckViews = stackChecks.map((item) => {
    const status = stackCheckStatus(item, completedChecks, 'anonymous');
    return {
      ...studioStackCheckView(item, completedChecks, 'anonymous'),
      status,
      statusLabel: stackCheckStatusLabel(status),
    };
  });

  useEffect(() => {
    useDashboardStore.persist.rehydrate();
  }, []);

  // A stored completed pack drives the header + transcript without requiring a
  // Saved videos combobox click (#2244). Failed or orphaned runs are never
  // auto-selected on load so /studio always starts calm and clean.
  useEffect(() => {
    if (autoSelectedPackRef.current) return;
    if (selectedVideoId || studioQueryFromSearchParams(searchParams) || searchParams.get('sample') === '1') {
      autoSelectedPackRef.current = true;
      return;
    }
    const completeVideos = videos.filter((video) => video.status === 'complete');
    const targetId = studioResolveAutoSelectedPackId({
      selectedVideoId,
      videos: completeVideos,
    });
    if (targetId) {
      autoSelectedPackRef.current = true;
      selectVideo(targetId);
    }
  }, [selectedVideoId, videos, searchParams, selectVideo]);

  const runAnalysis = useCallback(async (raw: string) => {
    const handoff = resolveStudioHandoff(raw);
    if (!handoff) {
      setMessage('Need a valid YouTube URL.');
      return;
    }
    const next = handoff.watchUrl;
    setUrl(next);
    // Cancel any in-flight run and clear prior errors before starting a new one.
    runAbortRef.current?.abort();
    sampleAbortRef.current?.abort();
    const controller = new AbortController();
    runAbortRef.current = controller;
    const priorIds = new Set(useDashboardStore.getState().videos.map((v) => v.id));
    setBusy(true);
    setExportToast(null);
    selectVideo(null);
    setMessage('Fetching transcript…');
    const tick = window.setInterval(() => {
      if (controller.signal.aborted || runAbortRef.current !== controller) return;
      const matches = useDashboardStore
        .getState()
        .videos.filter(
          (v) =>
            !priorIds.has(v.id) &&
            (v.url === next || v.url.includes(handoff.videoId)),
        );
      if (matches.length === 0) return;
      selectVideo(matches[0].id);
    }, 250);
    const stopTick = () => window.clearInterval(tick);
    controller.signal.addEventListener('abort', stopTick, { once: true });
    try {
      const id = await processVideo(next, { signal: controller.signal });
      if (runAbortRef.current !== controller) return;
      if (controller.signal.aborted) {
        setMessage(ANALYSIS_STOPPED_MESSAGE);
        return;
      }
      skipMessageResetForIdRef.current = id;
      selectVideo(id);
      const video = useDashboardStore.getState().videos.find((v) => v.id === id);
      const ready =
        (video?.transcript?.trim().length ?? 0) >= 40 || (video?.events?.length ?? 0) > 0;
      if (video?.status === 'failed') {
        setMessage(video.failure?.message?.trim() || 'Analysis failed.');
      } else {
        setMessage(
          studioPasteOutcomeMessage({
            hasUsableTranscript: ready,
            packCitation: video?.videoPack ? studioPackCitation(video.videoPack) : null,
          }),
        );
      }
    } catch (err) {
      if (runAbortRef.current !== controller) return;
      if (controller.signal.aborted) {
        setMessage(ANALYSIS_STOPPED_MESSAGE);
      } else {
        setMessage(err instanceof Error ? err.message : 'Analysis failed.');
      }
    } finally {
      window.clearInterval(tick);
      controller.signal.removeEventListener('abort', stopTick);
      if (runAbortRef.current === controller) {
        runAbortRef.current = null;
        setBusy(false);
      }
    }
  }, [processVideo, selectVideo]);

  const cancelAnalysis = useCallback(() => {
    runAbortRef.current?.abort();
    runAbortRef.current = null;
    sampleAbortRef.current?.abort();
    setBusy(false);
    setMessage(ANALYSIS_STOPPED_MESSAGE);
  }, []);

  const runSample = useCallback(async () => {
    runAbortRef.current?.abort();
    runAbortRef.current = null;
    setBusy(false);
    sampleAbortRef.current?.abort();
    const controller = new AbortController();
    sampleAbortRef.current = controller;
    for (const video of useDashboardStore.getState().videos) {
      if (video.sample) removeVideo(video.id);
    }
    const citation = loadSamplePack();
    const id = crypto.randomUUID();
    addVideo({
      id,
      title: `Sample · ${citation.videoId}`,
      url: SAMPLE_WATCH_URL,
      status: 'processing',
      progress: 0,
      sample: { label: SAMPLE_LABEL, capturedAt: SAMPLE_CAPTURED_AT },
    });
    skipMessageResetForIdRef.current = id;
    selectVideo(id);
    setUrl(SAMPLE_WATCH_URL);
    setExportToast(null);
    setSampleRunning(true);
    setMessage('Replaying the cached sample pack stage by stage…');
    try {
      await replaySamplePack({
        citation,
        signal: controller.signal,
        apply: (patch) => updateVideo(id, patch),
      });
      if (sampleAbortRef.current === controller) {
        setMessage('Sample ready. Select tasks to dispatch, or paste your own URL for a fresh extraction.');
      }
    } catch (error) {
      if (!controller.signal.aborted) {
        console.error('[studio] sample replay failed', error);
      }
      updateVideo(id, {
        status: 'failed',
        failure: {
          stage: 'analysis',
          message: controller.signal.aborted ? ANALYSIS_STOPPED_MESSAGE : 'Sample replay failed.',
          retryable: true,
          failedAt: new Date().toISOString(),
        },
      });
    } finally {
      if (sampleAbortRef.current === controller) {
        sampleAbortRef.current = null;
        setSampleRunning(false);
      }
    }
  }, [addVideo, removeVideo, selectVideo, updateVideo]);

  useEffect(() => {
    if (sampleStartedRef.current || searchParams.get('sample') !== '1') return;
    sampleStartedRef.current = true;
    // Next tick: the mount-time rehydrate effect must settle first, or it would
    // normalize the freshly persisted in-progress sample record to failed.
    window.setTimeout(() => void runSample(), 0);
  }, [searchParams, runSample]);

  useEffect(() => {
    applyStudioQueryAutoStart({
      query: studioQueryFromSearchParams(searchParams),
      startedKey: autoStartedKey,
      start: (watchUrl) => {
        void runAnalysis(watchUrl);
      },
      onResolved: (watchUrl) => {
        setUrl(watchUrl);
      },
      onInvalidQuery: (raw) => {
        setUrl(raw);
        setMessage(studioInvalidHandoffMessage(raw));
      },
    });
    // One-shot kick from ?video= so Home paste starts the live pack path.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    // Release the module-level Strict Mode guard when Studio truly unmounts so
    // re-entering /studio?video= with the same id (re-paste, or retry after a
    // failed run) auto-starts again. Deferred so React's synchronous Strict
    // Mode unmount/remount still sees the guard and does not double-start.
    return () => {
      window.setTimeout(() => resetStudioQueryAutoStart(), 0);
    };
  }, []);

  const analyze = (event?: FormEvent) => {
    event?.preventDefault();
    void runAnalysis(url);
  };

  const transcriptWorking = busy;

  useEffect(() => {
    if (!transcriptWorking) {
      setElapsed(0);
      return;
    }
    const started = Date.now();
    const timer = window.setInterval(() => {
      setElapsed(Math.floor((Date.now() - started) / 1000));
    }, 250);
    return () => window.clearInterval(timer);
  }, [transcriptWorking]);

  const videoId = useMemo(() => getYouTubeId(url || selected?.url || ''), [url, selected?.url]);
  const watchHref = useMemo(() => safeYouTubeWatchHref(videoId), [videoId]);
  // Destructure at the hook call so render reads booleans + a callback ref,
  // not properties of an object that also carries refs (react-hooks/refs).
  const {
    containerRef,
    ready: playerReady,
    failed: playerFailed,
    direct: playerDirect,
    currentTime: playerCurrentTime,
    duration: playerDuration,
    seekTo,
  } = useYouTubePlayer(videoId, { direct: preferDirectEmbed });

  useEffect(() => {
    setPreferDirectEmbed(false);
  }, [videoId]);

  const playerPhase = studioPlayerPhase({
    videoId: videoId || null,
    loaded: playerReady,
    failed: playerFailed,
  });
  const playerOverlay = studioPlayerOverlay(playerPhase);
  // The hook owns the nocookie iframe and its seek ref. The shell only hides
  // the cover; it does not swap in a second iframe.
  const showDirectEmbed = preferDirectEmbed || playerDirect;
  const showErrorCover = !showDirectEmbed && playerPhase === 'error';
  const embedErrorText = studioPlayerOverlay('error');
  const eventCount = studioPackExtractedEvents(selected?.videoPack?.pack).length;
  const eventsEmptyMessage = studioEventsEmptyMessage({
    busy: transcriptWorking,
    hasCompletedRun: Boolean(selected && selected.status !== 'processing'),
    eventCount,
    hasTranscript: Boolean(selected?.transcript?.trim()),
    hasArchitecture: Boolean(packFormation.architecture),
    artifactCount: packFormation.artifacts.length,
    toolCount: packFormation.tools.length,
  });
  const hasPayload = studioCanExport({
    transcript: selected?.transcript,
    eventCount,
    hasArchitecture: Boolean(packFormation.architecture),
    artifactCount: packFormation.artifacts.length,
    toolCount: packFormation.tools.length,
    hasLinkedSopSteps: Boolean(linkedSop?.steps.length),
    hasProjectScaffold: Boolean(selected?.insights?.project_scaffold),
  });
  const shipCta = studioShipCta({ canExport: hasPayload, holdReason });
  const runState = busy ? 'working' : selected ? 'ready' : 'idle';
  const quality = studioRunQuality(
    selected?.jobId ? { ok: true, status: 200, jobId: selected.jobId } : null,
    false,
    Boolean(videoId || selected),
    { transcript: selected?.transcript, eventCount },
  );
  const shellPack = selected?.videoPack?.pack;
  const canSeekActiveVideo = studioPackTimelineCanSeek({
    videoId,
    packVideoId: shellPack?.video_id,
  });
  const handleAnalyzeUrl = useCallback(
    (submittedUrl: string) => {
      void runAnalysis(submittedUrl);
    },
    [runAnalysis],
  );

  const exportPkg = async () => {
    const projectLabel = selected ? formatSavedVideoLabel(selected) : 'uvai-project';
    const filename = studioExportFilename(
      safeProjectName(projectLabel),
    );
    const insightActions = (selected?.insights?.actions || []).flatMap((action) => {
      if (typeof action === 'string') {
        return action.trim() ? [{ title: action.trim() }] : [];
      }
      return action.title?.trim() ? [action] : [];
    });
    const actions = actionsFromStudioRun({
      insightActions,
      events: selected?.events,
    });
    if (
      actions.length === 0 &&
      !selected?.insights?.project_scaffold &&
      !linkedSop?.steps.length &&
      !packFormation.architecture &&
      packFormation.artifacts.length === 0 &&
      packFormation.tools.length === 0
    ) {
      const toast = studioExportToastMessage({ ok: false, kind: 'empty', filename });
      setExportToast(toast);
      return;
    }
    try {
      const pkg = buildStudioShipPackage({
        projectName: projectLabel,
        actions,
        projectScaffold: selected?.insights?.project_scaffold,
        linkedSop: linkedSop || undefined,
        templateOptions,
        videoPack: selected?.videoPack
          ? {
              videoId: selected.videoPack.videoId,
              sourceUrl: selected.videoPack.sourceUrl,
              sourceHash: selected.videoPack.sourceHash,
              packId: selected.videoPack.packId,
              visual: selected.videoPack.pack,
              requirements: selected.videoPack.pack.requirements,
            }
          : null,
        transcript: selected?.transcript
          ? { full_text: selected.transcript }
          : selected?.videoPack?.pack.transcript,
        sopSteps: linkedSop?.steps,
      });
      const result = await downloadScaffoldPackage(pkg);
      if (!result.ok) {
        if (result.status === 402 || result.upgradeRequired) {
          setExportToast(studioExportProRequiredToast());
          return;
        }
        const toast = studioExportToastMessage({
          ok: false,
          error: result.error,
        });
        setExportToast(toast);
        return;
      }
      const filename = result.filename || studioExportFilename(pkg.projectName);
      const kind =
        packFormation.architecture || packFormation.artifacts.length > 0
          ? 'pack'
          : linkedSop
            ? 'sop'
            : 'scaffold';
      const toast = officialTemplate
        ? {
            tone: 'success' as const,
            text: `Exported ${officialTemplate.clone} plus SOP and DEPLOY.md. ${filename}`,
          }
        : studioExportToastMessage({ ok: true, kind, filename });
      setExportToast(toast);
    } catch (err) {
      const toast = studioExportToastMessage({
        ok: false,
        error: err instanceof Error ? err.message : 'Export failed.',
        filename,
      });
      setExportToast(toast);
    }
  };

  const deploy = async () => {
    const next = (selected?.url || url).trim();
    if (!getYouTubeId(next)) {
      setMessage('Analyze a video before deploy.');
      return;
    }
    if (holdReason) {
      setMessage(holdReason);
      return;
    }
    setDeployBusy(true);
    const attemptVideoId = selectedVideoId ?? null;
    setGateReceipt(null);
    const recordHandoff = (backendReason: string) => {
      const gated = evaluateStudioDeployTransition({
        transitionId: studioDeployAttemptTransitionId({ videoId: attemptVideoId }),
        kind: 'handoff',
        backendReason,
        authority: { actor: 'anonymous' },
      });
      setGateReceipt(studioGateReceiptView(gated, { backendReason }));
      setMessage(backendReason);
    };
    try {
      const started = await startStudioDeploy({ url: next });
      if (useDashboardStore.getState().selectedVideoId !== attemptVideoId) return;
      if (started.status === 401 || started.status === 403) {
        router.push(`/login?callbackUrl=${encodeURIComponent(CANONICAL_STUDIO_PATH)}`);
        return;
      }
      if (started.gate) {
        setGateReceipt(started.gate);
        setMessage(started.gate.reason);
        return;
      }
      // POST answers 409 or an error and never includes a runId.
      recordHandoff(started.error || started.message || 'Deploy needs sign-in.');
    } catch (err) {
      if (useDashboardStore.getState().selectedVideoId !== attemptVideoId) return;
      recordHandoff(
        studioDeployOutcomeMessage({
          error: err instanceof Error ? err.message : 'Deploy failed.',
          runStatus: 'failed',
        }),
      );
    } finally {
      setDeployBusy(false);
    }
  };

  const packIdentity = studioPackIdentity(selected?.videoPack);
  const transcriptStage = studioTranscriptStage({
    busy: transcriptWorking,
    elapsedSeconds: elapsed,
    progress: selected?.progress,
    hasPack: Boolean(selected?.videoPack),
    hasPackIdentity: Boolean(packIdentity),
    hasTranscript: Boolean(selected?.transcript?.trim()),
    hasFailed: !transcriptWorking && selected?.status === 'failed',
  });
  const showTranscriptRetry = studioCanRetryTranscript({
    busy: transcriptWorking,
    hasFailed: selected?.status === 'failed',
    retryable: selected?.failure?.retryable !== false,
    elapsedSeconds: elapsed,
  });
  const statusText = sampleRunning
    ? `Replaying sample · ${selected?.progress ?? 0}% — ${message}`
    : transcriptWorking
    ? `Working · ${elapsed}s — ${transcriptStage.label}. ${studioTranscriptEtaLabel(elapsed)}`
    : message || studioStatusMessage(quality, runState, 'Analysis', false);

  const transcriptWordCount = selected?.transcript
    ? selected.transcript.trim().split(/\s+/).length
    : 0;

  const webMcpSnapshot: StudioWebMcpPackSnapshot = useMemo(
    () => ({
      videoId: selected?.videoPack?.videoId ?? (videoId || null),
      packId: selected?.videoPack?.packId ?? null,
      sourceUrl: selected?.videoPack?.sourceUrl ?? (url.trim() || null),
      sourceHash: selected?.videoPack?.sourceHash ?? null,
      busy: transcriptWorking,
      transcriptWordCount,
      chapterCount: shellPack?.chapters?.length ?? 0,
      actionCount: selected?.videoPack?.pack.action_items?.length ?? 0,
      toolCount: packFormation.tools.length,
      artifactCount: packFormation.artifacts.length,
    }),
    [
      selected?.videoPack,
      shellPack?.chapters?.length,
      videoId,
      url,
      transcriptWorking,
      transcriptWordCount,
      packFormation.tools.length,
      packFormation.artifacts.length,
    ],
  );
  const webMcpSnapshotRef = useRef<StudioWebMcpPackSnapshot>(webMcpSnapshot);
  const webMcpRunRef = useRef(runAnalysis);

  useEffect(() => {
    webMcpSnapshotRef.current = webMcpSnapshot;
  }, [webMcpSnapshot]);

  useEffect(() => {
    webMcpRunRef.current = runAnalysis;
  });

  useEffect(() => {
    const controller = new AbortController();
    void registerStudioWebMcpTools(
      {
        getSnapshot: () => webMcpSnapshotRef.current,
        onLoadUrl: (watchUrl, runImmediately) => {
          setUrl(watchUrl);
          if (runImmediately) {
            void webMcpRunRef.current(watchUrl);
          }
        },
      },
      { signal: controller.signal },
    ).catch((error: unknown) => {
      console.error('WebMCP tool registration failed:', error);
    });
    return () => {
      controller.abort();
    };
  }, []);

  const toolbarNode = (
    <>
      <form
        onSubmit={analyze}
        toolname="run_studio_video_analysis"
        tooldescription="Extract transcript, numbered chapters, events, and runnable deliverables from a YouTube video URL in UVAI Studio"
        className="flex min-w-0 flex-1 items-center gap-2"
        data-testid="studio-ide-url-form"
      >
        <label className="sr-only" htmlFor="youtube-url">
          YouTube URL
        </label>
        <input
          id="youtube-url"
          name="youtubeUrl"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            if (!busy && message) setMessage('');
          }}
          placeholder="Paste a YouTube link…"
          autoComplete="off"
          className="uvai-input min-w-0 flex-1 font-mono disabled:opacity-40"
        />
        {busy || sampleRunning ? (
          <button
            type="button"
            onClick={cancelAnalysis}
            data-testid="studio-ide-cancel"
            className="uvai-btn uvai-btn-danger shrink-0 !font-semibold"
          >
            Stop
          </button>
        ) : (
          <button
            type="submit"
            data-testid="studio-ide-run"
            className={clsx('uvai-btn shrink-0', !hasPayload && 'uvai-btn-primary')}
          >
            Analyze
          </button>
        )}
      </form>
      {videos.some((video) => video.videoPack) ? (
        <div className="flex min-w-0 items-center gap-1.5" data-testid="studio-ide-packs">
          <select
            id="stored-pack"
            value={selected?.videoPack ? selected.id : ''}
            disabled={busy}
            onChange={(event) => selectVideo(event.target.value || null)}
            aria-label="Saved videos"
            className="uvai-input min-w-0 max-w-48 truncate !py-1.5 !text-xs disabled:opacity-40"
          >
            <option value="">Saved videos</option>
            {videos.filter((video) => video.videoPack).map((video) => (
              <option key={video.id} value={video.id}>
                {formatSavedVideoLabel(video)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="flex items-center gap-1.5 sm:border-l sm:border-[var(--uvai-border-strong)] sm:pl-2" role="toolbar" aria-label="Pack actions">
        <button
          type="button"
          onClick={() => void exportPkg()}
          disabled={!shipCta.enabled}
          data-testid="studio-ide-ship"
          title={shipCta.hint}
          className={clsx(
            'uvai-btn inline-flex shrink-0 items-center gap-1.5 disabled:opacity-40',
            shipCta.enabled && hasPayload && 'uvai-btn-primary',
          )}
        >
          <Download className="h-4 w-4" aria-hidden />
          {shipCta.label}
        </button>
        <button
          type="button"
          data-testid="studio-deploy-button"
          onClick={() => void deploy()}
          disabled={deployBusy || !hasPayload || Boolean(holdReason)}
          aria-describedby="studio-preflight-hint"
          title={holdReason || studioDeployEnabledHint(false)}
          className="uvai-btn inline-flex shrink-0 items-center gap-1.5 disabled:opacity-40"
        >
          {deployBusy ? 'Checking preflight…' : studioDeployButtonLabel(false)}
        </button>
      </div>
      <p className="w-full min-w-0 font-mono text-[11px] leading-snug text-[var(--uvai-ink-faint)]" role="status" data-testid="studio-ide-status">
        {statusText}
      </p>
      {showTranscriptRetry && !transcriptWorking && selected?.status === 'failed' ? (
        <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--uvai-danger-border)] bg-[var(--uvai-danger-bg)] px-3 py-2 text-xs text-[var(--uvai-danger-ink)]">
          <span className="min-w-0 flex-1 truncate">
            {selected?.failure?.message || 'Extraction stopped before finishing.'}
          </span>
          <button
            type="button"
            data-testid="studio-transcript-retry"
            onClick={() => void runAnalysis(url || selected?.url || '')}
            className="uvai-btn shrink-0 !border-[var(--uvai-danger-border)] !bg-[var(--uvai-surface)] !px-3 !py-1 !text-xs font-medium !text-[var(--uvai-danger-ink)] hover:!opacity-90"
          >
            Retry transcript
          </button>
        </div>
      ) : showTranscriptRetry && transcriptWorking ? (
        <div className="flex w-full flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--uvai-border-strong)] bg-[var(--uvai-surface-warm)] px-3 py-1.5 text-xs text-[var(--uvai-ink-soft)]">
          <span className="min-w-0 flex-1 truncate">
            Still extracting — this video is taking longer than usual.
          </span>
          <button
            type="button"
            data-testid="studio-transcript-retry"
            onClick={() => void runAnalysis(url || selected?.url || '')}
            className="uvai-btn shrink-0 !px-3 !py-1 !text-xs font-medium"
          >
            Retry transcript
          </button>
        </div>
      ) : null}
    </>
  );

  const playerNode = (
    <div className="studio-video-wrap relative overflow-hidden rounded-lg border border-[var(--uvai-border-strong)] bg-black shadow-sm">
      {videoId ? (
        <div
          key={videoId}
          className="relative mx-auto aspect-video w-full overflow-hidden bg-neutral-950"
        >
              {!showDirectEmbed && !playerReady && !playerFailed ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={`https://i.ytimg.com/vi/${encodeURIComponent(videoId)}/hqdefault.jpg`}
                  alt={selected ? `${formatSavedVideoLabel(selected)} preview` : 'YouTube video preview'}
                  data-testid="studio-player-poster"
                  width={480}
                  height={360}
                  fetchPriority="high"
                  decoding="async"
                  onError={(event) => {
                    event.currentTarget.style.display = 'none';
                  }}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              ) : null}
              <div
                ref={containerRef}
                className="relative z-10 h-full w-full"
                data-testid="studio-player"
                title="YouTube source"
              />
              {!showDirectEmbed && playerOverlay && playerPhase === 'loading' && !showErrorCover ? (
                <button
                  type="button"
                  data-testid="studio-player-overlay"
                  onClick={() => setPreferDirectEmbed(true)}
                  aria-label="Play video"
                  className="group absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/30 px-4 text-center transition-colors hover:bg-black/20"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#146ef5] text-white shadow-md transition-transform group-hover:scale-105">
                    <Play className="ml-0.5 h-5 w-5 fill-current" aria-hidden />
                  </span>
                  <span className="rounded-full bg-black/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm">
                    {playerOverlay}
                  </span>
                </button>
              ) : showErrorCover ? (
                <div
                  data-testid="studio-player-overlay"
                  className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-neutral-950 px-4 text-center"
                >
                  <p className="max-w-sm text-sm font-medium text-white">{embedErrorText}</p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      data-testid="studio-player-retry"
                      onClick={() => setPreferDirectEmbed(true)}
                      className="uvai-btn !bg-white !px-3 !py-1 !text-xs !text-neutral-950"
                    >
                      Retry player
                    </button>
                    {watchHref ? (
                      <a
                        href={watchHref}
                        target="_blank"
                        rel="noreferrer"
                        data-testid="studio-player-open-youtube"
                        className="uvai-btn !px-3 !py-1 !text-xs text-white"
                      >
                        Open on YouTube
                      </a>
                    ) : null}
                  </div>
                </div>
              ) : null}
        </div>
      ) : (
        <div className="flex aspect-video w-full flex-col items-center justify-center gap-3 bg-[var(--uvai-surface)] px-6 text-center text-sm text-[var(--uvai-ink-faint)]">
          <p>Paste a YouTube link above or in chat to load the video.</p>
          <button
            type="button"
            data-testid="studio-try-sample"
            onClick={() => setUrl(FIXTURE)}
            disabled={busy}
            className="uvai-chip !px-3 !py-1 !text-xs font-medium text-[var(--uvai-ink)] hover:border-[var(--uvai-accent)] disabled:opacity-40"
          >
            Try sample
          </button>
        </div>
      )}
    </div>
  );

  const timelineNode = shellPack ? (
    <StudioPackTimeline
      pack={shellPack}
      canSeek={canSeekActiveVideo}
      onSeek={canSeekActiveVideo ? seekTo : undefined}
      // Selection-scoped: never scale/playhead from a mismatched URL's player.
      currentTime={canSeekActiveVideo ? playerCurrentTime : 0}
      playerDuration={canSeekActiveVideo ? playerDuration : null}
    />
  ) : null;

  const videoPaneNode = (
    <div className="studio-source-stack flex min-w-0 flex-col gap-3">
      {playerNode}
      {timelineNode}
      <div className="studio-steps-bar flex min-w-0 max-w-full flex-wrap items-center justify-between gap-2 px-3 py-1.5">
        <ol
          data-testid="studio-extraction-steps"
          aria-label="Extraction progress"
          className="studio-steps min-w-0 max-w-full flex-1 flex-wrap"
        >
          {(
            [
              { id: 'pack', label: 'Pack' },
              { id: 'captions', label: 'Captions' },
              { id: 'transcript', label: 'Transcript' },
              { id: 'events', label: 'Events' },
              { id: 'ready', label: 'Ready' },
            ] as const
          ).map((step, idx) => {
            const activeIdx =
              transcriptStage.id === 'ready'
                ? 4
                : transcriptStage.id === 'events'
                  ? 3
                  : transcriptStage.id === 'transcript'
                    ? 2
                    : transcriptStage.id === 'captions'
                      ? 1
                      : 0;
            const isDone =
              !transcriptWorking &&
              selected?.status !== 'failed' &&
              Boolean(selected?.videoPack || selected?.transcript?.trim());
            const isFailed = !transcriptWorking && selected?.status === 'failed';
            const stepState = isDone
              ? 'done'
              : isFailed
                ? idx < activeIdx
                  ? 'done'
                  : idx === activeIdx
                    ? 'failed'
                    : 'idle'
                : transcriptWorking
                  ? idx < activeIdx
                    ? 'done'
                    : idx === activeIdx
                      ? 'active'
                      : 'idle'
                  : 'idle';
            return (
              <li key={step.id} data-state={stepState} data-step={step.id}>
                {step.label}
              </li>
            );
          })}
        </ol>
        {watchHref ? (
          <a
            href={watchHref}
            target="_blank"
            rel="noreferrer"
            aria-label="Trouble with this video? Watch it directly on YouTube"
            title="Trouble with this video? Watch it directly on YouTube"
            data-testid="studio-watch-on-youtube"
            className="shrink-0 text-[11px] font-medium text-[var(--uvai-ink-soft)] underline-offset-2 hover:text-[var(--uvai-ink)] hover:underline"
          >
            YouTube ↗
          </a>
        ) : null}
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        {selected?.videoPack ? (
          <div className="uvai-card studio-pack-card min-w-0 max-w-full overflow-hidden p-3">
            <div className="studio-pack-card__head flex min-w-0 flex-wrap items-center justify-between gap-2">
              <p className="uvai-section-label">Extracted pack</p>
              <span className="min-w-0 max-w-full truncate font-mono text-[11px] font-semibold text-[var(--uvai-accent-ink)]">
                {selected.videoPack.sourceHash.slice(0, 12)}…
              </span>
            </div>
            <div className="studio-pack-card__chips mt-2 flex min-w-0 max-w-full flex-wrap items-center gap-1.5 text-[11px] text-[var(--uvai-ink-soft)]">
              {selected.videoPack.pack.action_items?.length ? (
                <span className="max-w-full truncate rounded-md border border-[var(--uvai-border)] bg-[var(--uvai-surface-warm)] px-2 py-0.5 font-medium">
                  {countLabel(selected.videoPack.pack.action_items.length, 'action')}
                </span>
              ) : null}
              {selected.videoPack.pack.stack?.tools?.length ? (
                <span className="max-w-full truncate rounded-md border border-[var(--uvai-border)] bg-[var(--uvai-surface-warm)] px-2 py-0.5 font-medium">
                  {countLabel(selected.videoPack.pack.stack.tools.length, 'tool')}
                </span>
              ) : null}
              {selected.videoPack.pack.code_snippets?.length ? (
                <span className="max-w-full truncate rounded-md border border-[var(--uvai-border)] bg-[var(--uvai-surface-warm)] px-2 py-0.5 font-medium">
                  {countLabel(selected.videoPack.pack.code_snippets.length, 'code file')}
                </span>
              ) : null}
              {transcriptWordCount > 0 ? (
                <span className="max-w-full truncate rounded-md border border-[var(--uvai-border)] bg-[var(--uvai-surface-warm)] px-2 py-0.5 font-medium">
                  {countLabel(transcriptWordCount, 'word')}
                </span>
              ) : null}
              {selected.status === 'complete' && !transcriptWorking ? (
                <span className="max-w-full truncate rounded-full border border-[#1E9A80]/45 bg-[#1E9A80]/15 px-2 py-0.5 font-semibold text-[#1E9A80]">
                  Ready
                </span>
              ) : transcriptWorking ? (
                <span className="max-w-full truncate rounded-full border border-[var(--uvai-accent)]/45 bg-[var(--uvai-accent-soft)] px-2 py-0.5 font-semibold text-[var(--uvai-accent-ink)]">
                  Working
                </span>
              ) : selected.status === 'failed' ? (
                <span className="max-w-full truncate rounded-full border border-[var(--uvai-danger-border)] bg-[var(--uvai-danger-bg)] px-2 py-0.5 font-semibold text-[var(--uvai-danger-ink)]">
                  Needs retry
                </span>
              ) : null}
            </div>
            <p className="studio-pack-card__url mt-2 min-w-0 max-w-full truncate text-xs text-[var(--uvai-ink-faint)]">
              {selected.videoPack.sourceUrl}
            </p>
            {selected.videoPack.pack.chapters?.length ? (
              <div className="studio-pack-card__jump mt-3 min-w-0 max-w-full border-t border-[var(--uvai-border)] pt-2.5">
                <p className="uvai-section-label mb-2">Quick jump</p>
                <ol className="flex min-w-0 flex-col gap-1.5">
                  {selected.videoPack.pack.chapters.slice(0, 4).map((chapter, index) => {
                    const canSeekPack = videoId === selected.videoPack?.pack.video_id;
                    return (
                      <li key={`${chapter.topic}-${index}`} className="min-w-0 max-w-full">
                        <button
                          type="button"
                          data-testid={`studio-quick-jump-${index}`}
                          disabled={!canSeekPack}
                          title={
                            canSeekPack
                              ? `Seek to ${chapter.start}s`
                              : 'Run analysis or switch URL back to this pack to seek.'
                          }
                          onClick={() => {
                            if (canSeekPack) seekTo(chapter.start);
                          }}
                          className="flex w-full min-w-0 max-w-full items-center justify-between gap-2 rounded-md border border-[var(--uvai-border)] bg-[var(--uvai-bg)] px-2.5 py-1.5 text-left text-xs transition-colors hover:border-[var(--uvai-border-strong)] hover:bg-[var(--uvai-surface-warm)] disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          <span className="flex min-w-0 flex-1 items-center gap-2">
                            <span className="shrink-0 font-mono text-[11px] font-semibold text-[var(--uvai-accent-ink)]">
                              {String(index + 1).padStart(2, '0')}
                            </span>
                            <span className="min-w-0 truncate text-[var(--uvai-ink)]">{chapter.topic}</span>
                          </span>
                          <span className="shrink-0 font-mono text-[11px] text-[var(--uvai-ink-faint)]">
                            {chapter.start}s
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </div>
            ) : null}
          </div>
        ) : (
          <div className="uvai-card studio-outline-card p-4">
            <p className="uvai-section-label">Workspace outline</p>
            <p className="mt-2 text-sm font-medium text-[var(--uvai-ink)]">
              Video-in, deliverables-out workflow
            </p>
            <ul className="mt-3 space-y-2 text-xs text-[var(--uvai-ink-soft)]">
              <li className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[var(--uvai-accent-ink)]">01</span>
                <span>Bound tasks linked to spoken timestamps</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[var(--uvai-accent-ink)]">02</span>
                <span>Numbered chapters, named tools & code files</span>
              </li>
              <li className="flex items-center gap-2">
                <span className="font-mono text-[11px] text-[var(--uvai-accent-ink)]">03</span>
                <span>Interactive chat, Live Preview & Pack Export</span>
              </li>
            </ul>
          </div>
        )}
      </div>
    </div>
  );

  const chatNode = (
    <StudioIdeChat
      videoId={selected?.videoPack?.videoId ?? (videoId || null)}
      packId={selected?.videoPack?.packId ?? null}
      disabled={transcriptWorking}
      isWorking={transcriptWorking}
      statusText={statusText}
      videoTitle={selected ? formatSavedVideoLabel(selected) : null}
      onSubmitUrl={handleAnalyzeUrl}
      onSeek={canSeekActiveVideo ? seekTo : undefined}
      quoteSignal={quoteSignal}
      artifactStreamInputs={{
        busy: transcriptWorking,
        stageId: transcriptStage.id,
        hasPack: Boolean(selected?.videoPack),
        hasPackIdentity: Boolean(packIdentity),
        hasTranscript: Boolean(selected?.transcript?.trim()),
        hasFailed: !transcriptWorking && selected?.status === 'failed',
        formation: {
          architecture: packFormation.architecture,
          artifacts: packFormation.artifacts,
          tools: packFormation.tools,
        },
      }}
    />
  );

  const handleActivityChange = (mode: StudioActivityMode) => {
    setActivityMode(mode);
    const section = studioOutputSectionForActivity(mode);
    if (section) setOutputSection(section);
  };

  const outputNode = (
    <StudioIdeOutput
      video={selected}
      eventsEmptyMessage={eventsEmptyMessage}
      stackChecks={stackCheckViews}
      activatedPacks={capabilityPackManifest.activated}
      availablePacks={capabilityPackManifest.available}
      generatorFamily={capabilityPackManifest.generatorFamily}
      onAddPack={(packId) => {
        setForceAddedPackIds((prev) => addCapabilityPack(prev, packId));
      }}
      previewVideoId={selected?.videoPack?.videoId ?? videoId ?? null}
      transcriptEta={transcriptWorking ? studioTranscriptEtaLabel(elapsed) : null}
      showTranscriptRetry={showTranscriptRetry}
      onRetryTranscript={() => void runAnalysis(url || selected?.url || '')}
      activeSection={outputSection}
      onSeek={canSeekActiveVideo ? seekTo : undefined}
      onQuoteToChat={(text, timestampSec) => {
        setQuoteSignal((prev) => ({ text, timestampSec, nonce: (prev?.nonce ?? 0) + 1 }));
        setActivityMode('agents');
      }}
      specReview={
        selected?.videoPack?.pack ? (
          <GroundedSpecReview
            key={selected.id}
            videoId={selected.id}
            pack={selected.videoPack.pack}
            acknowledgment={selected.specReviewAcknowledgment}
            persistenceAvailable={dashboardPersistenceSucceeded()}
            onSeek={videoId === selected.videoPack.pack.video_id ? seekTo : undefined}
            onAcknowledge={(value) => {
              if (useDashboardStore.getState().selectedVideoId !== selected.id) return false;
              updateVideo(selected.id, { specReviewAcknowledgment: value });
              return dashboardPersistenceSucceeded();
            }}
          />
        ) : undefined
      }
    />
  );

  return (
    <div className="template-studio flex min-h-screen flex-col text-[var(--uvai-ink)]">
      <Nav variant="rail" defaultCollapsed rightSlot={<StudioAuthNavLink />} />

      <StudioIdeShell
        activityMode={activityMode}
        onActivityChange={handleActivityChange}
        toolbar={toolbarNode}
        videoPane={videoPaneNode}
        chatPane={chatNode}
        outputPane={outputNode}
      />


      <p id="studio-preflight-hint" className="sr-only">
        {studioDeployEnabledHint(false)}
      </p>

      {gateReceipt ? (
        <div className="border-t border-[var(--uvai-border)] bg-[var(--uvai-surface)]">
          <div className="mx-auto max-w-[1360px] px-4 py-2 sm:px-6">
            <StudioGateReceiptCard receipt={gateReceipt} />
          </div>
        </div>
      ) : null}

      {exportToast ? (
        <div
          data-testid="studio-export-toast"
          role={exportToast.tone === 'error' ? 'alert' : 'status'}
          className={clsx(
            'studio-export-toast',
            exportToast.tone === 'success' ? 'studio-export-toast--success' : 'studio-export-toast--error',
          )}
        >
          {exportToast.text}
        </div>
      ) : null}

    </div>
  );
}
