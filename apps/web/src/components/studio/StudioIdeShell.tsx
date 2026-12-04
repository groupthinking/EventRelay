'use client';

import { type ReactNode, useEffect, useRef, useState } from 'react';
import { MessageSquare, X } from 'lucide-react';
import type { StudioActivityMode, StudioOutputSection } from '@/lib/studio-ia-modes';
import '@/styles/studio-cards.css';
import '@/styles/studio-workbench.css';
import '@/styles/studio-simple.css';

const RESULT_TABS = [
  { id: 'tools', label: 'Tasks' },
  { id: 'files', label: 'Transcript' },
] as const;
const SECTION_ACTIVITY: Record<StudioOutputSection, StudioActivityMode> = {
  tasks: 'tools', transcript: 'files', preview: 'canvas', code: 'code',
};

export type StudioIdeShellProps = {
  toolbar: ReactNode;
  videoPane: ReactNode;
  chatPane: ReactNode;
  outputPane: ReactNode;
  detailsRail?: ReactNode;
  emptyPane?: ReactNode;
  hasSource?: boolean;
  hasPack?: boolean;
  hasResults?: boolean;
  activeSection?: StudioOutputSection;
  activityMode?: StudioActivityMode;
  onActivityChange?: (mode: StudioActivityMode) => void;
  /** Increment to reveal the Video pane on mobile (for example after a seek). */
  revealVideoNonce?: number;
};

export default function StudioIdeShell({
  toolbar,
  videoPane,
  chatPane,
  outputPane,
  detailsRail,
  emptyPane,
  hasSource = true,
  hasPack = false,
  hasResults = true,
  activeSection,
  activityMode: controlledActivity,
  onActivityChange,
  revealVideoNonce = 0,
}: StudioIdeShellProps) {
  const [uncontrolledActivity, setUncontrolledActivity] = useState<StudioActivityMode>('tools');
  const activityMode = controlledActivity ?? uncontrolledActivity;
  const [mobileSource, setMobileSource] = useState(false);
  const [seenRevealNonce, setSeenRevealNonce] = useState(revealVideoNonce);
  if (seenRevealNonce !== revealVideoNonce) {
    setSeenRevealNonce(revealVideoNonce);
    setMobileSource(true);
  }
  const [previousActivity, setPreviousActivity] = useState<StudioActivityMode>('tools');
  const chatDialog = useRef<HTMLDialogElement>(null);
  const chatTrigger = useRef<HTMLButtonElement>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const chatOpen = activityMode === 'agents' && hasPack;
  const outputMode = activeSection ? SECTION_ACTIVITY[activeSection] : activityMode === 'agents' ? previousActivity : activityMode;

  const selectActivity = (mode: StudioActivityMode) => {
    if (mode === 'agents' && activityMode !== 'agents') setPreviousActivity(activityMode);
    if (controlledActivity === undefined) setUncontrolledActivity(mode);
    onActivityChange?.(mode);
    setMobileSource(false);
  };

  const closeChat = () => {
    selectActivity(activeSection ? SECTION_ACTIVITY[activeSection] : previousActivity);
  };

  useEffect(() => {
    const dialog = chatDialog.current;
    if (!dialog) return;
    if (chatOpen && !dialog.open) {
      returnFocus.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
      dialog.showModal();
    } else if (!chatOpen && dialog.open) {
      dialog.close();
      const target = returnFocus.current;
      if (target?.isConnected && target !== document.body) target.focus();
      else chatTrigger.current?.focus();
    }
  }, [chatOpen]);

  return (
    <main
      data-testid="studio-ide-shell"
      data-shell="source-to-tasks"
      data-activity={activityMode}
      className="uvai-cards studio-simple"
      aria-label="Studio workspace"
    >
      <div data-testid="studio-ide-toolbar" className={hasSource ? 'studio-simple-toolbar' : 'studio-simple-start'}>
        {!hasSource && emptyPane}
        {toolbar}
      </div>

      {hasSource && (
        <>
          {hasResults && <div className="studio-mobile-source-toggle" role="group" aria-label="Workspace view">
            <button type="button" aria-pressed={mobileSource} onClick={() => setMobileSource(true)}>Video</button>
            <button type="button" aria-pressed={!mobileSource} onClick={() => setMobileSource(false)}>Results</button>
          </div>}
          <div className="studio-simple-workspace" data-results={hasResults} data-testid="studio-stage-workspace">
            <section
              data-testid="studio-ide-video-pane"
              aria-label="Source video"
              className="studio-simple-source"
              data-mobile-hidden={hasResults && !mobileSource}
            >
              {videoPane}
            </section>
            {hasResults && <section
              data-testid="studio-ide-output-pane"
              aria-label="Video results"
              className="studio-simple-results"
              data-mobile-hidden={mobileSource}
            >
              <div className="studio-results-toolbar">
                <div role="tablist" aria-label="Video results" className="studio-result-tabs">
                  {RESULT_TABS.map(({ id, label }, index) => (
                    <button
                      key={id}
                      type="button"
                      role="tab"
                      id={`studio-result-tab-${id}`}
                      data-testid={`studio-activity-${id}`}
                      aria-selected={outputMode === id}
                      aria-controls="studio-result-panel"
                      tabIndex={outputMode === id || (outputMode !== 'tools' && outputMode !== 'files' && index === 0) ? 0 : -1}
                      onClick={() => selectActivity(id)}
                      onKeyDown={(event) => {
                        const next = event.key === 'Home' ? 'tools' : event.key === 'End' ? 'files'
                          : event.key === 'ArrowLeft' || event.key === 'ArrowRight' ? RESULT_TABS[1 - index].id : null;
                        if (!next) return;
                        event.preventDefault();
                        selectActivity(next);
                        document.getElementById(`studio-result-tab-${next}`)?.focus();
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {hasPack && (
                  <button
                    ref={chatTrigger}
                    type="button"
                    data-testid="studio-activity-agents"
                    className="studio-ask-button"
                    aria-controls="studio-chat-drawer"
                    aria-expanded={chatOpen}
                    onClick={() => selectActivity('agents')}
                  >
                    <MessageSquare size={16} aria-hidden="true" /> Ask about this video
                  </button>
                )}
              </div>
              <div
                id="studio-result-panel"
                role={outputMode === 'tools' || outputMode === 'files' ? 'tabpanel' : 'region'}
                aria-labelledby={outputMode === 'tools' || outputMode === 'files' ? `studio-result-tab-${outputMode}` : undefined}
                aria-label={outputMode === 'code' ? 'Code and checks' : outputMode === 'canvas' ? 'Hosted preview' : undefined}
                className="studio-result-content"
              >
                {outputPane}
              </div>
              {hasPack && (
                <details className="studio-advanced">
                  <summary>Advanced: code, checks and hosted preview</summary>
                  <div className="studio-advanced-actions">
                    <button type="button" className="uvai-btn" data-testid="studio-activity-code" aria-pressed={outputMode === 'code'} onClick={() => selectActivity('code')}>Code and checks</button>
                    <button type="button" className="uvai-btn" data-testid="studio-activity-canvas" aria-pressed={outputMode === 'canvas'} onClick={() => selectActivity('canvas')}>Hosted preview</button>
                  </div>
                  {detailsRail}
                </details>
              )}
            </section>}
          </div>
        </>
      )}

      <dialog
        ref={chatDialog}
        id="studio-chat-drawer"
        aria-labelledby="studio-chat-heading"
        className="studio-chat-drawer"
        onCancel={(event) => { event.preventDefault(); closeChat(); }}
        onClick={(event) => {
          if (event.target !== event.currentTarget) return;
          const bounds = event.currentTarget.getBoundingClientRect();
          if (event.clientX < bounds.left || event.clientX > bounds.right || event.clientY < bounds.top || event.clientY > bounds.bottom) closeChat();
        }}
      >
        <header className="studio-drawer-header">
          <h2 id="studio-chat-heading">Ask about this video</h2>
          <button type="button" aria-label="Close chat" onClick={closeChat} autoFocus><X size={20} aria-hidden="true" /></button>
        </header>
        <div data-testid="studio-ide-chat-pane" className="studio-drawer-body">{chatPane}</div>
      </dialog>
    </main>
  );
}
