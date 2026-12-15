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
} from '@/lib/official-templates';
import {
  compileCapabilityPackManifest,
  templateSelectionFromManifest,
} from '@/lib/capability-packs';
import { clsx } from 'clsx';
import VideoAppShell from '@/components/VideoAppShell';
import StudioSourceEvidence from '@/components/studio/StudioSourceEvidence';
import StudioCreationIntent, { parseCreationIntent, type CreationIntent } from '@/components/studio/StudioCreationIntent';
import StudioLaunchPanel from '@/components/studio/StudioLaunchPanel';
import { ANALYSIS_STOPPED_MESSAGE, dashboardPersistenceSucceeded, useDashboardStore, type Video } from '@/store/dashboard-store';
import GroundedSpecReview from '@/components/GroundedSpecReview';
import { chaptersFromPack, sopStepsFromPack, visualEventsFromPack } from '@/lib/emit-app-builder-sandbox';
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
import { inspectGroundedSpec } from '@/lib/grounded-build-spec';
import { projectStudioBoundTasks } from '@/lib/studio-bound-tasks';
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

const SAMPLE_READY_MESSAGE = 'Sample ready to review. Cached replay, not live extraction or executed work.';

export default function OneLoopStudio() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const [intentOverride, setIntentOverride] = useState<{ query: string | null; value: CreationIntent } | null>(null);
  const viewQuery = searchParams.get('view');
  const [viewOverride, setViewOverride] = useState<{ query: string | null; open: boolean } | null>(null);
  const launchOpen = viewOverride?.query === viewQuery ? viewOverride.open : viewQuery === 'launch';
  const intentQuery = searchParams.get('intent');
  const creationIntent = intentOverride?.query === intentQuery ? intentOverride.value : parseCreationIntent(intentQuery);
  const [quickActionSignal, setQuickActionSignal] = useState<{ prompt: string; nonce: number } | null>(null);
  const [url, setUrl] = useState('');
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [message, setMessage] = useState('');
  const runAbortRef = useRef<AbortController | null>(null);
  const sampleAbortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);
  const sampleStartedRef = useRef(false);
  const [sampleRunning, setSampleRunning] = useState(false);
  const [approvedChecklist, setApprovedChecklist] = useState<{
    rowId: string;
    pack: NonNullable<Video['videoPack']>['pack'];
  } | null>(null);
  const [checklistRunKey, setChecklistRunKey] = useState<string | null>(null);
  const [deployBusy, setDeployBusy] = useState(false);
  const [gateReceipt, setGateReceipt] = useState<StudioGateReceiptView | null>(null);
  const completedChecks: string[] = [];
  const [preferDirectEmbed, setPreferDirectEmbed] = useState(false);
  const [samplePlayback, setSamplePlayback] = useState(false);
  const [fitScreen, setFitScreen] = useState(false);
  const fitToggleRef = useRef<HTMLButtonElement>(null);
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
  const currentPack = selected?.videoPack?.pack;
  const checklistSteps = currentPack ? sopStepsFromPack({
    requirements: currentPack.requirements,
    chapters: chaptersFromPack(currentPack.chapters),
    visualEvents: visualEventsFromPack(currentPack),
  }) : [];
  const checklistSourceKey = selected?.videoPack ? JSON.stringify([selected.videoPack.videoId, selected.videoPack.sourceHash, checklistSteps.map((step) => [step.id, step.title, step.description, step.timestamp])]) : null;
  const canPlanChecklist = Boolean(currentPack && checklistSteps.length > 0 && selected?.status === 'complete');
  const checklistApproved = Boolean(
    canPlanChecklist && selected && currentPack &&
    approvedChecklist?.rowId === selected.id && approvedChecklist.pack === currentPack,
  );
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
    () => compileCapabilityPackManifest(linkedSop),
    [linkedSop],
  );
  const templateOptions = useMemo(
    () => templateSelectionFromManifest(capabilityPackManifest),
    [capabilityPackManifest],
  );

  useEffect(() => {
    setUrl((current) => current || selected?.url || '');
    setGateReceipt(null);
    setApprovedChecklist(null);
    setChecklistRunKey(null);
    setExportToast(null);
    setPreferDirectEmbed(false);
    setSamplePlayback(false);
    if (skipMessageResetForIdRef.current === selectedVideoId) {
      skipMessageResetForIdRef.current = null;
    } else if (!runAbortRef.current) {
      setMessage('');
    }
  }, [selectedVideoId, selected?.url]);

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

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      // Strict Mode remounts effects synchronously; only abort on a real exit.
      queueMicrotask(() => {
        if (!mountedRef.current) {
          runAbortRef.current?.abort();
          sampleAbortRef.current?.abort();
        }
      });
    };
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
    setActivityMode('tools');
    setOutputSection('tasks');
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
  }, [processVideo, selectVideo, setActivityMode, setOutputSection]);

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
    setActivityMode('tools');
    setOutputSection('tasks');
    setMessage('Replaying the cached sample pack stage by stage…');
    try {
      await replaySamplePack({
        citation,
        signal: controller.signal,
        apply: (patch) => updateVideo(id, patch),
      });
      if (sampleAbortRef.current === controller) {
        setMessage(SAMPLE_READY_MESSAGE);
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
  }, [addVideo, removeVideo, selectVideo, updateVideo, setActivityMode, setOutputSection]);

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

  useEffect(() => {
    if (!fitScreen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setFitScreen(false);
      fitToggleRef.current?.focus();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fitScreen]);

  const analyze = (event?: FormEvent) => {
    event?.preventDefault();
    void runAnalysis(url);
  };

  const transcriptWorking = busy || sampleRunning;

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
  // The card describes the selected source, not whatever is typed in the URL box.
  const sourceVideoId = useMemo(
    () => getYouTubeId(selected?.videoPack?.sourceUrl || selected?.url || '') ?? '',
    [selected?.videoPack?.sourceUrl, selected?.url],
  );
  const watchHref = useMemo(() => safeYouTubeWatchHref(videoId), [videoId]);
  const sourceWatchHref = useMemo(() => safeYouTubeWatchHref(sourceVideoId), [sourceVideoId]);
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
  const shellPack = selected?.videoPack?.pack;
  const eventCount = studioPackExtractedEvents(selected?.videoPack?.pack).length;
  // An identity-only pack carries a `cite:youtube:<id>` placeholder, not transcript text.
  const packFullText = shellPack?.transcript?.full_text;
  const packTranscriptText = [
    packFullText === `cite:youtube:${shellPack?.video_id}` ? '' : packFullText,
    ...(shellPack?.transcript?.segments?.map((segment) => segment.text) ?? []),
  ].map((text) => text?.trim() ?? '').filter(Boolean).join(' ');
  const hasTranscriptEvidence = Boolean(selected?.transcript?.trim()) || packTranscriptText.length > 0;
  const hasTaskEvidence = Boolean(
    shellPack?.action_items?.length ||
      (shellPack ? projectStudioBoundTasks(inspectGroundedSpec(shellPack)).tasks.length : 0),
  );
  const eventsEmptyMessage = studioEventsEmptyMessage({
    busy: transcriptWorking,
    hasCompletedRun: Boolean(selected && selected.status !== 'processing'),
    eventCount,
    hasTranscript: hasTranscriptEvidence,
    hasArchitecture: Boolean(packFormation.architecture),
    artifactCount: packFormation.artifacts.length,
    toolCount: packFormation.tools.length,
  });
  const hasPayload = studioCanExport({
    transcript: selected?.transcript || packTranscriptText,
    eventCount,
    hasArchitecture: Boolean(packFormation.architecture),
    artifactCount: packFormation.artifacts.length,
    toolCount: packFormation.tools.length,
    hasLinkedSopSteps: Boolean(linkedSop?.steps.length),
    hasProjectScaffold: Boolean(selected?.insights?.project_scaffold),
  });
  const shipCta = studioShipCta({ canExport: hasPayload || checklistApproved, holdReason });
  const runState = busy ? 'working' : selected ? 'ready' : 'idle';
  const quality = studioRunQuality(
    selected?.jobId ? { ok: true, status: 200, jobId: selected.jobId } : null,
    false,
    Boolean(videoId || selected),
    { transcript: selected?.transcript, eventCount },
  );
  const canSeekActiveVideo = studioPackTimelineCanSeek({
    videoId,
    packVideoId: shellPack?.video_id,
  });
  const sampleFrame =
    selected?.sample && canSeekActiveVideo
      ? shellPack?.keyframes?.find((frame) => frame.image_path)
      : undefined;
  // Any seek, including to the start, reveals the player so the cached cover cannot hide it.
  // On mobile the Source pane is activity-driven; switch to video so the seek is visible.
  const seekActive = (seconds: number) => {
    setSamplePlayback(true);
    setActivityMode('video');
    seekTo(seconds);
  };
  const exportPkg = async () => {
    const projectLabel = checklistApproved
      ? `${selected?.videoPack?.videoId ?? 'uvai'}-checklist`
      : selected ? formatSavedVideoLabel(selected) : 'uvai-project';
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
      !checklistApproved &&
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
        actions: checklistApproved ? [] : actions,
        projectScaffold: checklistApproved ? undefined : selected?.insights?.project_scaffold,
        linkedSop: checklistApproved ? undefined : linkedSop || undefined,
        templateOptions: checklistApproved ? undefined : templateOptions,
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
        sopSteps: checklistApproved ? checklistSteps : linkedSop?.steps,
      });
      if (checklistApproved && currentPack) {
        pkg.files['BUILD_PLAN.md'] = [
          '# Interactive checklist',
          '',
          `Source: ${currentPack.source_url}`,
          'Mark a video-derived step complete and verify it stays checked after a browser reload.',
          'Progress stays in this browser. No integrations or deployment are required to run it locally.',
          '',
          ...checklistSteps.map((step) => `- [ ] ${step.title.replace(/\s+/g, ' ')}`),
        ].join('\n');
      }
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
      const toast = checklistApproved
        ? { tone: 'success' as const, text: `Checklist downloaded. ${filename}` }
        : officialTemplate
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
    ? 'Replaying a cached sample, not running a live extraction.'
    : transcriptWorking
    ? `Working · ${elapsed}s — ${transcriptStage.label}.`
    : message || (selected?.sample && selected.status === 'complete' ? SAMPLE_READY_MESSAGE
      : selected ? studioStatusMessage(quality, runState, 'Analysis', false) : 'A tutorial, walkthrough, or process recording works best.');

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
          inputMode="url"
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
            Analyze video
          </button>
        )}
      </form>
      {videos.some((video) => video.videoPack) ? (
        <div className="flex min-w-0 items-center gap-1.5" data-testid="studio-ide-packs">
          <select
            id="stored-pack"
            value={selected?.videoPack ? selected.id : ''}
            disabled={transcriptWorking}
            onChange={(event) => {
              const video = videos.find((item) => item.id === event.target.value);
              selectVideo(video?.id ?? null);
              if (video) setUrl(video.url);
            }}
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
      <div className="flex items-center gap-1.5 sm:border-l sm:border-[var(--uvai-border-strong)] sm:pl-2" role="toolbar" aria-label="Build actions">
        <button
          type="button"
          onClick={() => void exportPkg()}
          disabled={!shipCta.enabled || transcriptWorking}
          data-testid="studio-ide-ship"
          title={checklistApproved
            ? 'Download the approved checklist as a ZIP'
            : shipCta.enabled
              ? 'Download the video workspace ZIP. Unverified tools are not a production hold.'
              : 'Analyze a video before downloading.'}
          className={clsx(
            'uvai-btn inline-flex shrink-0 items-center gap-1.5 disabled:opacity-40',
            shipCta.enabled && hasPayload && 'uvai-btn-primary',
          )}
        >
          <Download className="h-4 w-4" aria-hidden />
          {checklistApproved ? 'Download build' : 'Download workspace'}
        </button>
        <button
          type="button"
          data-testid="studio-deploy-button"
          onClick={() => void deploy()}
          disabled={deployBusy || transcriptWorking || !hasPayload || Boolean(holdReason)}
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
      {!selected && !transcriptWorking && (
        <button type="button" data-testid="studio-try-sample" className="studio-sample-button" onClick={() => void runSample()}>
          Try sample — no setup needed
        </button>
      )}
    </>
  );

  const playerNode = (
    <div className="studio-video-wrap relative overflow-hidden rounded-lg border border-[var(--uvai-border-strong)] bg-black shadow-sm">
      {videoId ? (
        <div
          key={videoId}
          data-fit={fitScreen}
          className="studio-player-frame relative mx-auto aspect-video w-full overflow-hidden bg-neutral-950"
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
              {sampleFrame?.image_path && !samplePlayback && (
                <button type="button" className="absolute inset-0 z-30 bg-black text-white"
                  aria-label="Play the sample source video"
                  onClick={() => { setSamplePlayback(true); setPreferDirectEmbed(true); }}>
                  {/* This still is bundled with the sample's actual source evidence. */}
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={sampleFrame.image_path} alt={sampleFrame.desc || 'Cached frame from the sample source video'} className="h-full w-full object-contain" />
                  <span className="absolute inset-0 flex items-center justify-center">
                    <span className="flex h-14 w-14 items-center justify-center rounded-full bg-[var(--uvai-accent)] text-[var(--uvai-on-accent)]"><Play size={24} aria-hidden="true" /></span>
                  </span>
                  <span className="absolute bottom-3 left-3 rounded bg-black/80 px-3 py-1 text-xs">Cached source frame · {sampleFrame.t_s}s · Play video</span>
                </button>
              )}
              {!showDirectEmbed && playerOverlay && playerPhase === 'loading' && !showErrorCover ? (
                <button
                  type="button"
                  data-testid="studio-player-overlay"
                  onClick={() => setPreferDirectEmbed(true)}
                  aria-label="Play video"
                  className="group absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 bg-black/30 px-4 text-center transition-colors hover:bg-black/20"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[var(--uvai-accent)] text-[var(--uvai-on-accent)] shadow-md transition-transform group-hover:scale-105">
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
          <p>The source video will appear here when the run starts.</p>
        </div>
      )}
    </div>
  );

  const fitToggleNode = videoId ? (
    <button
      ref={fitToggleRef}
      type="button"
      data-testid="studio-fit-toggle"
      aria-pressed={fitScreen}
      onClick={() => setFitScreen((value) => !value)}
      className="uvai-btn self-start text-xs"
    >
      {fitScreen ? 'Exit fit to screen (Esc)' : 'Fit to screen'}
    </button>
  ) : null;

  const timelineNode = shellPack ? (
    <StudioPackTimeline
      pack={shellPack}
      canSeek={canSeekActiveVideo}
      onSeek={canSeekActiveVideo ? seekActive : undefined}
      // Selection-scoped: never scale/playhead from a mismatched URL's player.
      currentTime={canSeekActiveVideo ? playerCurrentTime : 0}
      playerDuration={canSeekActiveVideo ? playerDuration : null}
    />
  ) : null;

  const videoPaneNode = (
    <div className="studio-source-stack flex min-w-0 flex-col gap-3">
      {selected?.sample && (
        <p className="studio-sample-notice" data-testid="studio-sample-notice">
          Cached sample · captured {selected.sample.capturedAt.slice(0, 10)}.
          {' '}Replayed locally, not a live extraction or a verified build.
        </p>
      )}
      {playerNode}
      {fitToggleNode}
      {(transcriptWorking || selected?.status === 'failed') && (
        <ol
          data-testid="studio-extraction-steps"
          aria-label="Evidence received"
          className="studio-evidence-steps"
        >
          {[
            { id: 'pack', label: 'Source identity', received: Boolean(packIdentity) },
            { id: 'transcript', label: 'Transcript', received: hasTranscriptEvidence },
            { id: 'events', label: 'Task proposals', received: hasTaskEvidence },
          ].map((step) => {
            const failed = selected?.status === 'failed';
            const stepState = step.received ? 'done' : failed ? 'failed' : 'idle';
            return (
              <li key={step.id} data-state={stepState} data-step={step.id}>
                <span>{step.label}</span>
                <span>{step.received ? 'Received' : failed ? 'Unavailable' : 'Waiting'}</span>
              </li>
            );
          })}
        </ol>
      )}
      {selected && (
        <section className="studio-source-meta" aria-label="Source details">
          <h2>{formatSavedVideoLabel(selected)}</h2>
          <p>{transcriptWorking ? 'Receiving evidence. Partial results stay available.' : selected.status === 'failed' ? 'Run incomplete. Review the available evidence or retry.' : 'Review the source before acting on a task.'}</p>
          {sourceWatchHref && <a href={sourceWatchHref} target="_blank" rel="noreferrer" data-testid="studio-watch-on-youtube" className="inline-flex min-h-11 items-center text-[var(--uvai-accent-ink)] underline underline-offset-4">Open source on YouTube ↗</a>}
          {selected.videoPack && (
            <details>
              <summary className="cursor-pointer content-center">Source details and chapters</summary>
              <dl>
                <div><dt>Source</dt><dd>{selected.videoPack.sourceUrl}</dd></div>
                <div><dt>Source hash</dt><dd className="font-mono">{selected.videoPack.sourceHash}</dd></div>
                <div><dt>Acquisition method</dt><dd>{selected.sample ? 'Cached pipeline response' : selected.provenance?.acquisitionMethod || 'Unavailable'}</dd></div>
                <div><dt>{selected.sample ? 'Captured at' : selected.status === 'failed' ? 'Run started at' : 'Acquired at'}</dt><dd>{selected.sample?.capturedAt || selected.provenance?.acquiredAt || 'Unavailable'}</dd></div>
                <div><dt>Transcript segments</dt><dd>{shellPack?.transcript?.segments?.length ?? 'Unavailable'}</dd></div>
                <div><dt>Saved</dt><dd>{selected.sample ? 'Cached sample on this device' : 'On this device; not platform history'}</dd></div>
              </dl>
              {timelineNode}
              {shellPack?.chapters?.map((chapter, index) => (
                <button key={`${chapter.topic}-${index}`} type="button" data-testid={`studio-quick-jump-${index}`} disabled={!canSeekActiveVideo}
                  title={canSeekActiveVideo ? `Seek to ${chapter.start}s` : 'Source player does not match this evidence.'}
                  onClick={() => { if (canSeekActiveVideo) seekActive(chapter.start); }}
                  className="block w-full py-2 text-left text-[var(--uvai-accent-ink)] disabled:opacity-50">
                  <span className="font-mono">{chapter.start}s</span> · {chapter.topic}
                </button>
              ))}
            </details>
          )}
        </section>
      )}
      <StudioSourceEvidence video={selected} onSeek={canSeekActiveVideo ? seekActive : undefined} />
    </div>
  );

  const prepareCreation = (prompt: string) => {
    setViewOverride({ query: viewQuery, open: false });
    setActivityMode('agents');
    setQuickActionSignal((previous) => ({ prompt, nonce: (previous?.nonce ?? 0) + 1 }));
  };

  const chatNode = (
    <>
    <StudioCreationIntent intent={creationIntent} onChange={(value) => setIntentOverride({ query: intentQuery, value })} ready={Boolean(selected?.videoPack) && !transcriptWorking} onCreate={prepareCreation} />
    <StudioIdeChat
      quickActionSignal={quickActionSignal}
      sample={Boolean(selected?.sample)}
      videoId={selected?.videoPack?.videoId ?? (videoId || null)}
      packId={selected?.videoPack?.packId ?? null}
      disabled={transcriptWorking}
      isWorking={transcriptWorking}
      statusText={statusText}
      videoTitle={selected ? formatSavedVideoLabel(selected) : null}
      onSeek={canSeekActiveVideo ? seekActive : undefined}
      quoteSignal={quoteSignal}
      checklistPlan={selected && currentPack && canPlanChecklist && !transcriptWorking ? {
        steps: checklistSteps.length,
        approved: checklistApproved,
        run: () => setChecklistRunKey(checklistSourceKey),
        browser: checklistApproved && checklistSourceKey && checklistSourceKey === checklistRunKey ? {
          steps: checklistSteps, sourceKey: checklistSourceKey,
        } : undefined,
        approve: () => setApprovedChecklist({ rowId: selected.id, pack: currentPack }),
      } : undefined}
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
    </>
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
      previewVideoId={selected?.videoPack?.videoId ?? videoId ?? null}
      transcriptEta={transcriptWorking ? studioTranscriptEtaLabel(elapsed) : null}
      showTranscriptRetry={showTranscriptRetry}
      onRetryTranscript={() => void runAnalysis(url || selected?.url || '')}
      activeSection={outputSection}
      onSeek={canSeekActiveVideo ? seekActive : undefined}
      onQuoteToChat={selected?.videoPack && !transcriptWorking ? (text, timestampSec) => {
        setQuoteSignal((prev) => ({ text, timestampSec, nonce: (prev?.nonce ?? 0) + 1 }));
        setActivityMode('agents');
      } : undefined}
      specReview={
        selected?.videoPack?.pack ? (
          <GroundedSpecReview
            key={selected.id}
            videoId={selected.id}
            pack={selected.videoPack.pack}
            acknowledgment={selected.specReviewAcknowledgment}
            persistenceAvailable={dashboardPersistenceSucceeded()}
            onSeek={videoId === selected.videoPack.pack.video_id ? seekActive : undefined}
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
    <VideoAppShell>

      <StudioIdeShell
        activityMode={activityMode}
        onActivityChange={handleActivityChange}
        toolbar={toolbarNode}
        videoPane={videoPaneNode}
        chatPane={chatNode}
        outputPane={outputNode}
        launchRequested={launchOpen}
        onLaunchChange={(open) => setViewOverride({ query: viewQuery, open })}
        launchPane={<StudioLaunchPanel video={selected} ready={Boolean(selected?.videoPack) && !transcriptWorking} onPrompt={prepareCreation} />}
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

    </VideoAppShell>
  );
}
