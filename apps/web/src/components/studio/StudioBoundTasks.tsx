'use client';

import { useEffect, useId, useMemo, useState } from 'react';
import type { Video } from '@/store/dashboard-types';
import { hashReviewContent, inspectGroundedSpec, type ReviewInspection } from '@/lib/grounded-build-spec';
import { projectStudioBoundTasks, type StudioBoundTask } from '@/lib/studio-bound-tasks';

type Pack = NonNullable<Video['videoPack']>['pack'];
type Chapter = NonNullable<Pack['chapters']>[number];
const SUMMARY_TASK_TITLE = 'detailed video summary generation';
const CITATION_CLASS = 'font-mono text-xs text-[var(--uvai-accent-ink)] underline underline-offset-4 hover:text-[var(--uvai-ink)] focus-visible:outline-2 focus-visible:outline-offset-2';

function timestamp(seconds: number): string {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const tail = String(whole % 60).padStart(2, '0');
  return hours ? `${hours}:${String(minutes).padStart(2, '0')}:${tail}` : `${minutes}:${tail}`;
}

/** A source-bound planning view. No action or check is executed by this panel. */
export default function StudioBoundTasks({ pack, onSeek }: { pack?: Pack; onSeek?: (seconds: number) => void }) {
  const inspection = useMemo<ReviewInspection>(() => (
    pack ? inspectGroundedSpec(pack) : { status: 'unavailable', issues: [] }
  ), [pack]);
  const view = useMemo(() => projectStudioBoundTasks(inspection), [inspection]);
  const [digest, setDigest] = useState<{ inspection: ReviewInspection; status: 'valid' | 'mismatch' | 'unavailable' } | null>(null);
  const [exportError, setExportError] = useState('');
  const summaryChapters = useMemo(() => (pack?.chapters ?? []).filter((chapter) =>
    Number.isFinite(chapter.start) && Number.isFinite(chapter.end) && chapter.start >= 0 &&
    chapter.end >= chapter.start && chapter.topic.trim() && chapter.key_points.some((point) => point.trim()),
  ), [pack]);

  useEffect(() => {
    if (inspection.status !== 'available') return;
    let current = true;
    void hashReviewContent(inspection.canonical).then((hash) => {
      if (current) setDigest({ inspection, status: hash === inspection.contentHash ? 'valid' : 'mismatch' });
    }).catch(() => {
      if (current) setDigest({ inspection, status: 'unavailable' });
    });
    return () => { current = false; };
  }, [inspection]);
  const digestStatus = digest?.inspection === inspection ? digest.status : 'checking';

  function exportTasks() {
    if (view.status !== 'available' || digestStatus !== 'valid' || !view.tasks.length) return;
    let url: string | undefined;
    try {
      const blob = new Blob([JSON.stringify({
        version: 'uvai-bound-tasks/v1',
        kind: 'proposed-work',
        ...view,
      }, null, 2)], { type: 'application/json' });
      url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `uvai-tasks-${view.source.videoId}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      setExportError('');
    } catch {
      setExportError('The task file could not be downloaded. Please try again.');
    } finally {
      if (url) {
        const downloadUrl = url;
        // Give the browser time to consume the download before releasing it.
        window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
      }
    }
  }

  if (view.status !== 'available') {
    return (
      <section aria-label="Bound tasks" data-testid="studio-bound-tasks" className="uvai-card p-6">
        <h2 className="text-lg font-medium text-[var(--uvai-ink)]">Every task starts with its source.</h2>
        <p className="mt-3 text-sm leading-relaxed text-[var(--uvai-ink-soft)]">
          {view.status === 'invalid'
            ? 'The task bindings could not be validated. Review the source issues before continuing.'
            : view.status === 'source-unavailable'
              ? 'The source is unavailable. A usable Video Pack is needed to bind tasks and checks.'
              : 'Run a YouTube video to inspect source-linked tasks, expected outputs, and proposed checks here.'}
        </p>
        <p className="mt-3 text-xs text-[var(--uvai-ink-faint)]">No tasks have been executed or independently checked by this view.</p>
        {view.issues.length > 0 && (
          <ul className="mt-4 space-y-2 text-xs text-[var(--uvai-warn-ink)]" aria-label="Source issues">
            {view.issues.map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.message}</li>)}
          </ul>
        )}
      </section>
    );
  }

  if (digestStatus !== 'valid') {
    return (
      <section aria-label="Bound tasks" data-testid="studio-bound-tasks" className="uvai-card p-6">
        <h2 className="text-lg font-medium text-[var(--uvai-ink)]">Checking task bindings</h2>
        <p role="status" className="mt-3 text-sm text-[var(--uvai-ink-soft)]">
          {digestStatus === 'checking' ? 'Checking exact source and specification content…'
            : digestStatus === 'mismatch' ? 'The content digest does not match. Task display and export are held.'
              : 'Content verification is unavailable. Task display and export are held.'}
        </p>
      </section>
    );
  }
  const blockingIssues = view.issues.filter((issue) => issue.severity === 'blocking');
  return (
    <section aria-label="Bound tasks" data-testid="studio-bound-tasks" className="space-y-4">
      <header className="space-y-3 px-1">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-xl font-medium text-[var(--uvai-ink)]">Your next steps</h2>
            <p className="mt-1 text-xs text-[var(--uvai-ink-soft)]">{view.tasks.length} source-linked {view.tasks.length === 1 ? 'task' : 'tasks'}</p>
          </div>
          <button type="button" onClick={exportTasks} disabled={!view.tasks.length}
            className="uvai-btn uvai-btn-secondary !px-3 !py-2 !text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uvai-accent)]">
            Export tasks
          </button>
        </div>
        <p className="text-xs leading-relaxed text-[var(--uvai-ink-soft)]">
          Proposed tasks. Not executed or independently checked.
        </p>
        {exportError && <p role="alert" className="text-xs text-[var(--uvai-danger-ink)]">{exportError}</p>}
        <div className="flex flex-wrap gap-x-5">
        <details className="text-xs text-[var(--uvai-ink-faint)]">
          <summary className="cursor-pointer py-1 hover:text-[var(--uvai-ink-soft)]">Source identity</summary>
          <dl className="mt-2 space-y-2 break-all font-mono text-[11px]">
            <div><dt className="font-semibold text-[var(--uvai-ink-soft)]">Video Pack</dt><dd>{view.source.packId}</dd></div>
            <div><dt className="font-semibold text-[var(--uvai-ink-soft)]">Source hash</dt><dd>{view.source.sourceHash}</dd></div>
            <div><dt className="font-semibold text-[var(--uvai-ink-soft)]">Specification hash</dt><dd>{view.contentHash}</dd></div>
          </dl>
        </details>
        {view.issues.some((issue) => issue.severity === 'warning') && (
          <details className="text-xs text-[var(--uvai-ink-soft)]">
            <summary className="cursor-pointer py-1">Source limitations</summary>
            <ul className="mt-2 list-disc space-y-1 pl-4">
              {view.issues.filter((issue) => issue.severity === 'warning').map((issue, index) => (
                <li key={`${issue.code}-${index}`}>{issue.message}</li>
              ))}
            </ul>
          </details>
        )}
        </div>
      </header>
      {blockingIssues.length > 0 && (
        <details className="rounded-lg border border-[var(--uvai-warn-border)] bg-[var(--uvai-warn-bg)] px-4 py-1 text-xs text-[var(--uvai-warn-ink)]">
          <summary className="cursor-pointer content-center font-semibold">{blockingIssues.length} {blockingIssues.length === 1 ? 'issue' : 'issues'} to resolve before execution</summary>
          <ul className="mt-2 list-disc space-y-1 pl-4">
            {blockingIssues.map((issue, index) => <li key={`${issue.code}-${index}`}>{issue.message}</li>)}
          </ul>
        </details>
      )}
      {view.tasks.length === 0 ? <p className="uvai-card text-sm text-[var(--uvai-ink-soft)]">This specification contains no tasks.</p> : (
        <ol className="grid grid-cols-1 gap-4 lg:grid-cols-2" aria-label="Source-linked tasks">
          {view.tasks.map((task, index) => {
            const canTrySummary = task.title.trim().toLowerCase() === SUMMARY_TASK_TITLE &&
              task.citations.length > 0 && summaryChapters.length > 0;
            return <TaskRow key={task.id} task={task} index={index}
              summary={canTrySummary ? summaryChapters : undefined} onSeek={canTrySummary ? onSeek : undefined} />;
          })}
        </ol>
      )}
    </section>
  );
}

function TaskRow({ task, index, summary, onSeek }: {
  task: StudioBoundTask;
  index: number;
  summary?: Chapter[];
  onSeek?: (seconds: number) => void;
}) {
  return (
    <li className="uvai-card !p-0 overflow-hidden" data-testid="studio-bound-task">
      <div className="border-b border-[var(--uvai-border)] p-4">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <span className="font-mono text-[var(--uvai-ink-faint)]">{String(index + 1).padStart(2, '0')} · {task.id}</span>
          <span className="capitalize text-[var(--uvai-ink-soft)]">{task.classification} · {task.required ? 'Required' : 'Optional'}</span>
        </div>
        <h3 className="mt-2 !font-sans text-sm font-semibold text-[var(--uvai-ink)]">{task.title}</h3>
        {task.detail && <p className="mt-2 text-xs leading-relaxed text-[var(--uvai-ink-soft)]">{task.detail}</p>}
      </div>
      <div className="space-y-4 p-4">
        {summary && task.citations[0] && <SummaryPreview chapters={summary} sourceUrl={task.citations[0].sourceUrl} onSeek={onSeek} />}
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[var(--uvai-ink-faint)]">Source</p>
          {task.citations.length === 0 ? <p className="mt-2 text-xs text-[var(--uvai-warn-ink)]">No direct source citation. This task needs review.</p> : (
            <ul className="mt-2 space-y-3">
              {task.citations.map((citation, index) => (
                <li key={`${citation.kind}-${citation.index}-${index}`}>
                  <TimestampCitation seconds={citation.startSeconds} href={citation.sourceUrl} onSeek={onSeek}>
                    {timestamp(citation.startSeconds)}–{timestamp(citation.endSeconds)} · {citation.kind === 'transcript' ? 'Spoken source' : 'Visual observation'}
                  </TimestampCitation>
                  <blockquote className="mt-2 border-l-2 border-[var(--uvai-border-strong)] pl-3 text-xs leading-relaxed text-[var(--uvai-ink-soft)]">{citation.quote}</blockquote>
                </li>
              ))}
            </ul>
          )}
        </div>
        <details>
          <summary className="cursor-pointer content-center text-xs font-medium text-[var(--uvai-ink-soft)]">Expected output &amp; checks · Not run</summary>
          {task.checks.length === 0 ? <p className="mt-2 text-xs text-[var(--uvai-warn-ink)]">No acceptance criteria supplied. Define a check before execution.</p> : (
            <ul className="mt-2 space-y-3">
              {task.checks.map((check) => (
                <li key={check.id} className="rounded-md border border-[var(--uvai-border)] bg-[var(--uvai-surface-warm)] p-3 text-xs">
                  <div className="flex justify-between gap-2"><span className="font-mono text-[var(--uvai-ink-faint)]">{check.id}</span><span className="font-medium text-[var(--uvai-warn-ink)]">Not run</span></div>
                  <dl className="mt-2 space-y-1 leading-relaxed text-[var(--uvai-ink-soft)]">
                    <div><dt className="inline font-medium text-[var(--uvai-ink)]">Given </dt><dd className="inline">{check.given}</dd></div>
                    <div><dt className="inline font-medium text-[var(--uvai-ink)]">When </dt><dd className="inline">{check.when}</dd></div>
                    <div><dt className="inline font-medium text-[var(--uvai-ink)]">Then </dt><dd className="inline">{check.then}</dd></div>
                  </dl>
                </li>
              ))}
            </ul>
          )}
        </details>
        <p className="border-t border-[var(--uvai-border)] pt-3 text-[11px] leading-relaxed text-[var(--uvai-ink-faint)]">Action: not run · Output: not generated · Independent check: unverified</p>
      </div>
    </li>
  );
}

function TimestampCitation({ seconds, href, onSeek, children }: {
  seconds: number;
  href: string;
  onSeek?: (seconds: number) => void;
  children: React.ReactNode;
}) {
  return onSeek ? (
    <button type="button" className={`${CITATION_CLASS} min-h-6 text-left`} onClick={() => onSeek(seconds)}>
      {children}<span className="sr-only"> · Seek video</span>
    </button>
  ) : (
    <a href={href} target="_blank" rel="noopener noreferrer" className={CITATION_CLASS}>{children} ↗</a>
  );
}

function SummaryPreview({ chapters, sourceUrl, onSeek }: {
  chapters: Chapter[];
  sourceUrl: string;
  onSeek?: (seconds: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="space-y-3">
      <button type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)}
        className="uvai-btn uvai-btn-secondary !px-3 !py-2 !text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--uvai-accent)]">
        {open ? 'Hide summary' : 'Try summary'}
      </button>
      <section id={panelId} hidden={!open} aria-label="Read-only video summary">
        {open && (
          <div className="space-y-3 rounded-md border border-[var(--uvai-border)] bg-[var(--uvai-surface-warm)] p-3">
            <h4 className="text-sm font-semibold text-[var(--uvai-ink)]">Read-only video summary</h4>
            <p className="text-xs text-[var(--uvai-ink-soft)]">Saved chapter notes from this Video Pack. No task was run.</p>
            <ol className="space-y-3">
              {chapters.map((chapter, index) => {
                const href = new URL(sourceUrl);
                href.searchParams.set('t', `${Math.floor(chapter.start)}s`);
                return (
                  <li key={`${chapter.start}-${index}`} className="text-xs leading-relaxed text-[var(--uvai-ink-soft)]">
                    <TimestampCitation seconds={chapter.start} href={href.href} onSeek={onSeek}>
                      {timestamp(chapter.start)} · {chapter.topic}
                    </TimestampCitation>
                    <ul className="list-disc pl-4">
                      {chapter.key_points.map((point, pointIndex) => point.trim() && <li key={pointIndex}>{point}</li>)}
                    </ul>
                  </li>
                );
              })}
            </ol>
          </div>
        )}
      </section>
    </div>
  );
}
