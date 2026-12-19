'use client';

import { useState } from 'react';
import { Columns2, Maximize2 } from 'lucide-react';
import type { StudioIdeShellProps } from './StudioIdeShell';

const views = [
  ['tools', 'Tasks'], ['files', 'Transcript'], ['agents', 'Agent'],
  ['canvas', 'Preview'], ['code', 'Code'],
] as const;

/** Layout changes must never remount the player, the task review or the agent. */
export default function VideoStudio({
  toolbar, videoPane, chatPane, outputPane, activityMode, onActivityChange,
}: StudioIdeShellProps) {
  const [focus, setFocus] = useState(false);
  const current = !activityMode || activityMode === 'video' ? 'agents' : activityMode;
  return (
    <main className="vw-studio uvai-cards" data-testid="studio-ide-shell" data-focus={focus}>
      <div className="vw-tools" data-testid="studio-ide-toolbar">{toolbar}</div>
      <div className="vw-switch" role="group" aria-label="Workspace layout">
        <button type="button" aria-pressed={!focus} onClick={() => setFocus(false)}><Columns2 size={15} />Split</button>
        <button type="button" aria-pressed={focus} onClick={() => setFocus(true)}><Maximize2 size={15} />Focus</button>
      </div>
      <div className="vw-stage">
        <section aria-label="Video and source" data-testid="studio-ide-video-pane">{videoPane}</section>
        <aside className="vw-panel" aria-label="Work panel">
          <div className="vw-tabs" role="group" aria-label="Studio tools">
            {views.map(([id, title]) => (
              <button key={id} type="button" data-testid={'studio-activity-' + id}
                aria-pressed={current === id} onClick={() => onActivityChange?.(id)}>{title}</button>
            ))}
          </div>
          <div className="vw-body" hidden={current !== 'agents'} data-testid="studio-ide-chat-pane">{chatPane}</div>
          <div className="vw-body" hidden={current === 'agents'} data-testid="studio-ide-output-pane">{outputPane}</div>
        </aside>
      </div>
    </main>
  );
}
