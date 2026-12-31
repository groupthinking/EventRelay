'use client';

import { useRef, useState } from 'react';
import { videoWorkspace } from '@/lib/video-workspace';
import { studioVideoHref } from '@/lib/studio-handoff';
import Link from 'next/link';
import Image from 'next/image';
import { ArrowLeft, ArrowRight, ExternalLink, Play } from 'lucide-react';
import useSWR from 'swr';
import type { HomeVideoFeed } from '@/lib/home-video-feed';

async function fetchVideos(url: string): Promise<HomeVideoFeed> {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Video feed unavailable');
  return response.json();
}

export default function DailyVideoCarousel({ library = videoWorkspace }: { library?: boolean }) {
  const { data, error, isLoading, mutate } = useSWR<HomeVideoFeed>('/api/home/videos', fetchVideos, {
    refreshInterval: 24 * 60 * 60 * 1000,
    dedupingInterval: 60_000,
    errorRetryCount: 2,
    errorRetryInterval: 60_000,
  });
  const track = useRef<HTMLDivElement>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [firstVisible, setFirstVisible] = useState<number | null>(null);
  const [topic, setTopic] = useState('All');
  const [query, setQuery] = useState('');
  const feed = data?.videos ?? [];
  const videos = library ? feed.filter((video) =>
    (topic === 'All' || video.topic === topic) &&
    [video.channel, video.title, video.topic].join(' ').toLowerCase().includes(query.trim().toLowerCase()),
  ) : feed;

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
      aria-roledescription={library ? undefined : "carousel"}
      data-ready={isLoading ? 'false' : 'true'}
    >
      <div className="live-video-heading">
        <div className="live-video-heading-copy">
          <h2>{library ? 'Explore videos' : 'Tech. Business. AI.'}</h2>
          <span>{data?.delayed ? 'Feed refresh delayed' : 'New picks every 24h'}</span>
        </div>
        {library && <input type="search" className="uvai-input" aria-label="Search videos and channels"
          placeholder="Search videos and channels" value={query} onChange={(event) => {
            setQuery(event.target.value);
            setPlayingId(null);
          }} />}
        {!library && videos.length > 1 && (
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
      {library && feed.length > 0 && (
        <div className="vw-tabs" role="group" aria-label="Topics">
          {['All', ...new Set(feed.map((video) => video.topic))].map((item) => (
            <button type="button" key={item} aria-pressed={item === topic}
              onClick={() => { setTopic(item); setPlayingId(null); }}>{item}</button>
          ))}
        </div>
      )}
      {library && feed.length > 0 && !videos.length ? (
        <p role="status">No matches. <button type="button" onClick={() => { setTopic('All'); setQuery(''); }}>Clear filters</button></p>
      ) : videos.length ? (
        <>
          <div
            id="home-video-track"
            className="live-video-track"
            ref={track}
            tabIndex={library ? undefined : 0}
            role="group"
            aria-label={library ? "Video library" : "Scroll through the latest videos"}
            onScroll={library ? undefined : () => {
              const element = track.current;
              if (!element) return;
              const left = element.getBoundingClientRect().left;
              const index = Array.from(element.children).findIndex((child) => child.getBoundingClientRect().right > left + 16);
              setFirstVisible(Math.max(0, index));
            }}
          >
            {videos.map((video, index) => {
              const studioHref = library ? studioVideoHref(video.id) : null;
              return (
                <article
                  key={video.id}
                  className="live-video-card"
                  role="group"
                  aria-roledescription={library ? undefined : "slide"}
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
                    {studioHref && (
                      <Link href={studioHref} prefetch={false} className="vw-analyze">
                        Analyze in Studio <ArrowRight size={14} aria-hidden />
                      </Link>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
          <p className="sr-only" role="status">{firstVisible !== null ? `Video ${firstVisible + 1} of ${videos.length}` : ''}</p>
          {(data?.partial || error) && <p className="live-video-notice" role="status">Some sources are temporarily unavailable. Showing available recent videos.</p>}
        </>
      ) : (
        <div className="live-video-empty" role="status">
          <p>{isLoading ? 'Finding the latest videos…' : error ? 'The video feed is temporarily unavailable.' : 'No new videos from these channels this week. Check back soon.'}</p>
          {!isLoading && <button type="button" onClick={() => void mutate()}>Try again</button>}
        </div>
      )}
    </section>
  );
}
