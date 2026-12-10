'use client';

import { useEffect, useRef } from 'react';
import { mountChecklist } from '@/lib/browser-checklist';
import type { AppBuilderSopStep } from '@/lib/emit-app-builder-sandbox';

export default function StudioBrowserChecklist({ steps, sourceKey, onSeek }: {
  steps: readonly AppBuilderSopStep[];
  sourceKey: string;
  onSeek?: (seconds: number) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const seek = useRef(onSeek);
  useEffect(() => { seek.current = onSeek; }, [onSeek]);
  const canSeek = Boolean(onSeek);
  useEffect(() => {
    if (host.current) mountChecklist(host.current, {
      steps, progressKey: sourceKey, onSeek: canSeek ? (seconds) => seek.current?.(seconds) : undefined,
    });
  }, [steps, sourceKey, canSeek]);
  return <section aria-label="Interactive checklist" className="max-h-52 overflow-auto rounded border p-2">
    <h3 className="mb-2 text-sm font-semibold">Interactive checklist</h3>
    <div ref={host} />
  </section>;
}
