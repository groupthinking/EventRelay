'use client';

import { type ReactNode, useState } from 'react';
import {
  Bot,
  ChevronRight,
  Code2,
  FileText,
  ListChecks,
  Monitor,
  PanelRightClose,
  PanelRightOpen,
  Rocket,
} from 'lucide-react';
import type { StudioActivityMode } from '@/lib/studio-ia-modes';
import '@/styles/studio-cards.css';
import '@/styles/studio-workbench.css';
import '@/styles/studio-video.css';

export const MOBILE_PANES = ['video', 'chat', 'output'] as const;
export type MobilePane = (typeof MOBILE_PANES)[number];

const ACTIVITIES = [
  { id: 'agents', label: 'Agent', Icon: Bot },
  { id: 'files', label: 'Transcript', Icon: FileText },
  { id: 'tools', label: 'Tasks', Icon: ListChecks },
  { id: 'code', label: 'Code', Icon: Code2 },
  { id: 'canvas', label: 'Preview', Icon: Monitor },
] as const;

export type StudioIdeShellProps = {
  toolbar: ReactNode;
  videoPane: ReactNode;
  chatPane: ReactNode;
  outputPane: ReactNode;
  detailsRail?: ReactNode;
  activityMode?: StudioActivityMode;
  onActivityChange?: (mode: StudioActivityMode) => void;
  launchPane?: ReactNode;
  launchRequested?: boolean;
  onLaunchChange?: (open: boolean) => void;
};

export default function StudioIdeShell({
  toolbar,
  videoPane,
  chatPane,
  outputPane,
  detailsRail,
  activityMode: controlledActivity,
  onActivityChange,
  launchPane,
  launchRequested = false,
  onLaunchChange,
}: StudioIdeShellProps) {
  const [uncontrolledActivity, setUncontrolledActivity] =
    useState<StudioActivityMode>('video');
  const [contextCollapsed, setContextCollapsed] = useState(false);
  const [localLaunchOpen, setLocalLaunchOpen] = useState(launchRequested);
  const launchOpen = onLaunchChange ? launchRequested : localLaunchOpen;
  const setLaunchOpen = onLaunchChange ?? setLocalLaunchOpen;
  const activityMode = controlledActivity ?? uncontrolledActivity;
  const isChat = activityMode === 'video' || activityMode === 'agents';
  const selectedTab = launchOpen ? 'launch' : isChat ? 'agents' : activityMode;

  function selectActivity(mode: StudioActivityMode) {
    if (controlledActivity === undefined) setUncontrolledActivity(mode);
    onActivityChange?.(mode);
    setLaunchOpen(false);
    setContextCollapsed(false);
  }

  return (
    <div
      className="creation-studio uvai-cards"
      data-testid="studio-ide-shell"
      data-shell="video-first"
      data-activity={activityMode}
      data-context-collapsed={contextCollapsed || undefined}
    >
      <div className="creation-studio-heading">
        <div>
          <span className="video-kicker">CREATE STUDIO</span>
          <h1>Watch it. Understand it. Make it.</h1>
        </div>
        <span className="creation-workspace-label">
          Your workspace <ChevronRight size={15} aria-hidden="true" />
        </span>
      </div>
      <div className="creation-toolbar" data-testid="studio-ide-toolbar">
        {toolbar}
      </div>
      <main
        className="creation-workspace"
        aria-label="Studio workspace"
        data-testid="studio-stage-workspace"
        data-context-collapsed={contextCollapsed || undefined}
      >
        <section
          className="creation-source"
          data-testid="studio-ide-video-pane"
          aria-label="Source video and evidence"
        >
          <div className="creation-panel-heading">
            <span>Source & evidence</span>
            <span
              className="creation-status-label"
              data-testid="studio-stage-plane"
            >
              proposed
            </span>
          </div>
          <div className="creation-source-body">{videoPane}</div>
        </section>
        <aside
          className="creation-context"
          id="studio-context-rail"
          data-testid="studio-context-rail"
          aria-label="Creation workspace"
        >
          <div className="creation-context-heading">
            <span>
              <Bot size={18} aria-hidden="true" />
              Build workspace
            </span>
            <button
              type="button"
              className="video-icon-button"
              data-testid="studio-context-collapse"
              aria-label={
                contextCollapsed
                  ? 'Show build workspace'
                  : 'Collapse context rail'
              }
              aria-expanded={!contextCollapsed}
              onClick={() => setContextCollapsed((value) => !value)}
            >
              {contextCollapsed ? (
                <PanelRightOpen size={18} />
              ) : (
                <PanelRightClose size={18} />
              )}
            </button>
          </div>
          <div className="creation-context-content" hidden={contextCollapsed}>
            <div
              className="creation-tabs"
              role="tablist"
              aria-label="Build workspace views"
              onKeyDown={(event) => {
                const tabs = Array.from(
                  event.currentTarget.querySelectorAll<HTMLButtonElement>(
                    '[role="tab"]',
                  ),
                );
                const current = tabs.indexOf(
                  document.activeElement as HTMLButtonElement,
                );
                const index =
                  event.key === 'ArrowRight'
                    ? (current + 1) % tabs.length
                    : event.key === 'ArrowLeft'
                      ? (current + tabs.length - 1) % tabs.length
                      : event.key === 'Home'
                        ? 0
                        : event.key === 'End'
                          ? tabs.length - 1
                          : null;
                if (index !== null) {
                  event.preventDefault();
                  tabs[index]?.focus();
                  tabs[index]?.click();
                }
              }}
            >
              {ACTIVITIES.map(({ id, label, Icon }) => (
                <button
                  type="button"
                  role="tab"
                  id={`creation-tab-${id}`}
                  aria-selected={selectedTab === id}
                  aria-controls={
                    id === 'agents'
                      ? 'studio-panel-chat'
                      : 'studio-panel-output'
                  }
                  tabIndex={selectedTab === id ? 0 : -1}
                  data-testid={`studio-activity-${id}`}
                  key={id}
                  onClick={() => selectActivity(id)}
                >
                  <Icon size={16} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
              {launchPane && (
                <button
                  type="button"
                  role="tab"
                  id="creation-tab-launch"
                  aria-selected={launchOpen}
                  aria-controls="studio-panel-launch"
                  tabIndex={launchOpen ? 0 : -1}
                  onClick={() => setLaunchOpen(true)}
                >
                  <Rocket size={16} aria-hidden="true" />
                  <span>Launch</span>
                </button>
              )}
            </div>
            <section
              id="studio-panel-chat"
              data-testid="studio-ide-chat-pane"
              role="tabpanel"
              aria-labelledby="creation-tab-agents"
              hidden={!isChat || launchOpen}
              className="creation-chat"
            >
              {chatPane}
            </section>
            <section
              id="studio-panel-output"
              data-testid="studio-ide-output-pane"
              role="tabpanel"
              aria-labelledby={`creation-tab-${isChat ? 'files' : activityMode}`}
              hidden={isChat || launchOpen}
              className="creation-output"
            >
              {outputPane}
            </section>
            <section
              id="studio-panel-launch"
              role="tabpanel"
              aria-labelledby="creation-tab-launch"
              hidden={!launchOpen}
              className="creation-launch"
            >
              {launchPane}
            </section>
          </div>
        </aside>
        {detailsRail}
      </main>
    </div>
  );
}
