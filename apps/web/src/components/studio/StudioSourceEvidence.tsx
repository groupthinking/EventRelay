'use client';

import Image from 'next/image';
import { Eye, FileText, Play } from 'lucide-react';
import type { Video } from '@/store/dashboard-types';

export function safeEvidenceImage(
  path: string | null | undefined,
): string | null {
  if (!path) return null;
  return /^\/(?:sample-pack\/[A-Za-z0-9_-]{11}\/\d+\.jpg|api\/video\/pack\/frames\/[A-Za-z0-9_-]{11}\/\d+)$/.test(
    path,
  )
    ? path
    : null;
}

export default function StudioSourceEvidence({
  video,
  onSeek,
}: {
  video?: Video;
  onSeek?: (seconds: number) => void;
}) {
  const pack = video?.videoPack?.pack;
  if (!pack) return null;
  const segments = pack.transcript?.segments?.length ?? 0;
  const frames = pack.keyframes ?? [];
  return (
    <section
      className="creation-evidence"
      aria-label="Extracted source evidence"
    >
      <div className="creation-evidence-summary">
        <span>
          <FileText size={16} aria-hidden="true" />
          {segments
            ? `${segments} transcript segments`
            : 'Transcript unavailable'}
        </span>
        <span>
          <Eye size={16} aria-hidden="true" />
          {frames.length
            ? `${frames.length} visual observations`
            : 'No visual evidence'}
        </span>
      </div>
      {frames.length > 0 && (
        <>
          <div className="creation-evidence-title">
            <h3>What the video shows</h3>
            <span>Source frames</span>
          </div>
          <div className="creation-frame-grid">
            {frames.slice(0, 6).map((frame, index) => {
              const image = safeEvidenceImage(frame.image_path);
              return (
                <figure key={`${frame.t_s}-${index}`}>
                  <button
                    type="button"
                    disabled={!onSeek}
                    onClick={() => onSeek?.(frame.t_s)}
                    aria-label={`Go to source at ${frame.t_s} seconds`}
                  >
                    {image ? (
                      <Image
                        src={image}
                        alt={
                          frame.desc || `Source frame at ${frame.t_s} seconds`
                        }
                        width={320}
                        height={180}
                        unoptimized
                      />
                    ) : (
                      <span className="creation-frame-unavailable">
                        Frame image unavailable
                      </span>
                    )}
                    <span className="creation-frame-time">
                      <Play size={12} aria-hidden="true" />
                      {Math.floor(frame.t_s / 60)}:
                      {String(Math.floor(frame.t_s % 60)).padStart(2, '0')}
                    </span>
                  </button>
                  <figcaption>{frame.desc || 'Source observation'}</figcaption>
                </figure>
              );
            })}
          </div>
        </>
      )}
      <p className="creation-evidence-note">
        Evidence is limited to the transcript and frames received. Unseen
        behavior still needs verification.
      </p>
    </section>
  );
}
