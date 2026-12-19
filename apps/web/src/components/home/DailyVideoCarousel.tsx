'use client';

import { useRef, useState } from 'react';
import Image from 'next/image';
import { ArrowLeft, ArrowRight, ExternalLink, Play } from 'lucide-react';
import useSWR from 'swr';
import type { HomeVideoFeed } from '@/lib/home-video-feed';

async function fetchVideos(url: string): Promise<HomeVideoFeed> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Video feed unavailable');
  return response.json();
}

export default function DailyVideoCarousel() {
  const { data, error, isLoading, mutate } = useSWR<HomeVideoFeed>('/api/home/videos', fetchVideos, {
    refreshInterval: 24 * 60 * 60 * 1000,
    dedupingInterval: 60_000,
    errorRetryCount: 2,
    errorRetryInterval: 60_000,
  });
  const track = useRef<HTMLDivElement>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [firstVisible, setFirstVisible] = useState<number | null>(null);
  const videos = data?.videos ?? [];

  function scrollVideos(direction: -1 | 1) {
    const element = track.current;
    if (!element) return;
    const end = element.scrollWidth - element.clientWidth;
    const atEdge = direction === 1 ? element.scrollLeft >= end - 2 : element.scrollLeft <= 2;
    element.scrollTo({
      left: atEdge ? (direction === 1 ? 0 : end) : element.scrollLeft + direction * element.clientWidth,
      behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
    });
  }

  return (
    <section
      className="live-video-feed"
      aria-label="Latest videos in tech, business and AI"
      aria-roledescription="carousel"
      data-ready={isLoading ? 'false' : 'true'}
    >
      <div className="live-video-heading">
        <div className="live-video-heading-copy">
          <h2>Tech. Business. AI.</h2>
          <span>{data?.delayed ? 'Feed refresh delayed' : 'New picks every 24h'}</span>
        </div>
        {videos.length > 1 && (
          <div className="live-video-controls">
            <button type="button" onClick={() => scrollVideos(-1)} aria-label="Previous videos" aria-controls="home-video-track">
              <ArrowLeft size={16} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => scrollVideos(1)} aria-label="Next videos" aria-controls="home-video-track">
              <ArrowRight size={16} aria-hidden="true" />
            </button>
          </div>
        )}
      </div>
      {videos.length ? (
        <>
          <div
            id="home-video-track"
            className="live-video-track"
            ref={track}
            tabIndex={0}
            role="group"
            aria-label="Scroll through the latest videos"
            onScroll={() => {
              const element = track.current;
              if (!element) return;
              const left = element.getBoundingClientRect().left;
              const index = Array.from(element.children).findIndex((child) => child.getBoundingClientRect().right > left + 16);
              setFirstVisible(Math.max(0, index));
            }}
          >
            {videos.map((video, index) => (
              <article
                key={video.id}
                className="live-video-card"
                role="group"
                aria-roledescription="slide"
                aria-label={`${index + 1} of ${videos.length}: ${video.title}`}
              >
                <div className="live-video-media">
                  {playingId === video.id ? (
                    <iframe
                      src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`}
                      title={video.title}
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allowFullScreen
                    />
                  ) : (
                    <button type="button" className="live-video-play" onClick={() => setPlayingId(video.id)} aria-label={`Play ${video.title}`}>
                      <Image src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`} alt="" width={480} height={270} unoptimized />
                      <span className="live-video-play-icon"><Play size={20} fill="currentColor" aria-hidden="true" /></span>
                    </button>
                  )}
                </div>
                <div className="live-video-details">
                  <div className="live-video-meta">
                    <span>{video.topic}</span>
                    <time dateTime={video.publishedAt}>
                      {new Date(video.publishedAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })}
                    </time>
                  </div>
                  <h3>
                    <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noopener noreferrer" aria-label={`${video.title} (opens on YouTube)`}>
                      {video.title}
                    </a>
                  </h3>
                  <div className="live-video-source">
                    <span>{video.channel}</span>
                    <a href={`https://www.youtube.com/watch?v=${video.id}`} target="_blank" rel="noopener noreferrer" aria-label={`Watch ${video.title} on YouTube (opens in a new tab)`}>
                      <ExternalLink size={16} aria-hidden="true" />
                    </a>
                  </div>
                </div>
              </article>
            ))}
          </div>
          <p className="sr-only" role="status">{firstVisible !== null ? `Video ${firstVisible + 1} of ${videos.length}` : ''}</p>
          {(data?.partial || error) && <p className="live-video-notice" role="status">Some sources are temporarily unavailable. Showing available recent videos.</p>}
        </>
      ) : (
        <div className="live-video-empty" role="status">
          <p>{isLoading ? 'Finding the latest videos…' : error ? 'The video feed is temporarily unavailable.' : data?.partial ? 'Some sources are temporarily unavailable. No recent videos are available from the remaining sources.' : 'No new videos from these channels this week. Check back soon.'}</p>
          {!isLoading && <button type="button" onClick={() => void mutate()}>Try again</button>}
        </div>
      )}
    </section>
  );
}
