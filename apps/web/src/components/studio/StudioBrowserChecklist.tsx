'use client';

import { useState, type ReactNode } from 'react';
import type { AppBuilderSopStep } from '@/lib/emit-app-builder-sandbox';

function storageKey(sourceKey: string): string {
  return 'uvai:browser-checklist:v1:' + sourceKey;
}

function loadCompleted(sourceKey: string, stepCount: number): ReadonlySet<number> {
  const completed = new Set<number>();
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey(sourceKey)) ?? '[]');
    if (Array.isArray(saved)) {
      for (const n of saved) {
        if (Number.isInteger(n) && n >= 0 && n < stepCount) completed.add(n);
      }
    }
  } catch {
    // Private browsing or invalid storage: continue with empty progress.
  }
  return completed;
}

function jumpStamp(seconds: number): string {
  return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0');
}

export default function StudioBrowserChecklist({ steps, sourceKey, onSeek }: {
  steps: readonly AppBuilderSopStep[];
  sourceKey: string;
  onSeek?: (seconds: number) => void;
}) {
  const [progress, setProgress] = useState(() => ({
    sourceKey,
    completed: loadCompleted(sourceKey, steps.length),
  }));
  let completed = progress.completed;
  if (progress.sourceKey !== sourceKey) {
    completed = loadCompleted(sourceKey, steps.length);
    setProgress({ sourceKey, completed });
  }

  function toggle(index: number, checked: boolean) {
    const next = new Set(completed);
    if (checked) next.add(index);
    else next.delete(index);
    try {
      localStorage.setItem(storageKey(sourceKey), JSON.stringify([...next]));
    } catch {
      // Keep the in-session check usable when storage is blocked.
    }
    setProgress({ sourceKey, completed: next });
  }

  return (
    <section aria-label="Interactive checklist" className="max-h-52 overflow-auto rounded border p-2">
      <h3 className="mb-2 text-sm font-semibold">Interactive checklist</h3>
      <ol className="grid gap-3">
        {steps.map((step, index) => {
          const seconds = step.timestamp;
          let jump: ReactNode = null;
          if (onSeek && typeof seconds === 'number' && Number.isFinite(seconds) && seconds >= 0) {
            jump = (
              <button type="button" className="uvai-btn mt-1" onClick={() => onSeek(seconds)}>
                {`Jump to ${jumpStamp(seconds)} in the video`}
              </button>
            );
          }
          return (
            <li key={step.id || index}>
              <label className="flex items-start gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={completed.has(index)}
                  onChange={(event) => toggle(index, event.currentTarget.checked)}
                />
                <span>{step.title}</span>
              </label>
              {step.description ? <p className="text-xs">{step.description}</p> : null}
              {jump}
            </li>
          );
        })}
      </ol>
    </section>
  );
}
