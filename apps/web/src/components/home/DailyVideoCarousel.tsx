'use client';

import { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import {
  ArrowUpRight,
  CheckCircle2,
  Play,
  RefreshCw,
  SearchX,
  X,
} from 'lucide-react';
import useSWR from 'swr';
import type { HomeVideoFeed } from '@/lib/home-video-feed';

async function fetchVideos(url: string): Promise<HomeVideoFeed> {
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error('Video feed unavailable');
  return response.json();
}

export default function DailyVideoCarousel({ query = '' }: { query?: string }) {
  const { data, error, isLoading, mutate } = useSWR<HomeVideoFeed>(
    '/api/home/videos',
    fetchVideos,
    {
      refreshInterval: 24 * 60 * 60 * 1000,
      dedupingInterval: 60_000,
      errorRetryCount: 2,
      errorRetryInterval: 60_000,
    },
  );
  const [topic, setTopic] = useState('All videos');
  const [playingId, setPlayingId] = useState<string | null>(null);
  const videos = (data?.videos ?? []).filter(
    (video) =>
      (topic === 'All videos' || video.topic === topic) &&
      `${video.title} ${video.channel} ${video.topic}`
        .toLowerCase()
        .includes(query.toLowerCase().trim()),
  );
  return (
    <section
      className="video-library"
      aria-label="Latest videos in tech, business and AI"
      data-ready={!isLoading}
    >
      <div className="video-library-heading">
        <div>
          <h2>Find your next inspiration</h2>
          <p>Fresh perspectives. Real sources. Your next starting point.</p>
        </div>
        <span className="video-feed-refresh">
          <RefreshCw size={14} aria-hidden="true" />
          {data?.delayed ? 'Refresh delayed' : 'Updated daily'}
        </span>
      </div>
      <div
        className="video-filter-row"
        role="group"
        aria-label="Filter videos by topic"
      >
        {['All videos', 'AI', 'Tech', 'Business'].map((filter) => (
          <button
            key={filter}
            type="button"
            aria-pressed={topic === filter}
            onClick={() => setTopic(filter)}
          >
            {filter === 'AI'
              ? 'Artificial intelligence'
              : filter === 'Tech'
                ? 'Technology'
                : filter}
          </button>
        ))}
        {query && (
          <span className="video-search-count" role="status">
            {videos.length} results for “{query}”
          </span>
        )}
      </div>
      {videos.length > 0 ? (
        <div className="video-card-grid">
          {videos.map((video) => (
            <article className="video-feed-card" key={video.id}>
              <div className="video-card-media">
                {playingId === video.id ? (
                  <>
                    <iframe
                      src={`https://www.youtube-nocookie.com/embed/${video.id}?autoplay=1&rel=0`}
                      title={video.title}
                      allow="autoplay; encrypted-media; picture-in-picture"
                      referrerPolicy="strict-origin-when-cross-origin"
                      allowFullScreen
                    />
                    <button
                      type="button"
                      className="video-stop-playback"
                      aria-label="Close video player"
                      onClick={() => setPlayingId(null)}
                    >
                      <X size={16} />
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    aria-label={`Play ${video.title}`}
                    onClick={() => setPlayingId(video.id)}
                  >
                    <Image
                      src={`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`}
                      alt=""
                      width={480}
                      height={270}
                      unoptimized
                    />
                    <span className="video-card-play">
                      <Play size={23} fill="currentColor" aria-hidden="true" />
                    </span>
                    <span className="video-card-topic">{video.topic}</span>
                  </button>
                )}
              </div>
              <div className="video-card-information">
                <span className="video-channel-avatar" aria-hidden="true">
                  {video.channel === 'The Verge'
                    ? 'V'
                    : video.channel === 'CNBC'
                      ? 'C'
                      : '2P'}
                </span>
                <div>
                  <h3>
                    <Link
                      href={`/studio?video=${encodeURIComponent(`https://www.youtube.com/watch?v=${video.id}`)}`}
                    >
                      {video.title}
                    </Link>
                  </h3>
                  <p>
                    {video.channel}
                    <CheckCircle2 size={13} aria-hidden="true" />
                  </p>
                  <time dateTime={video.publishedAt}>
                    {new Date(video.publishedAt).toLocaleDateString('en-US', {
                      month: 'short',
                      day: 'numeric',
                      timeZone: 'UTC',
                    })}
                  </time>
                </div>
              </div>
              <Link
                className="video-card-build"
                href={`/studio?video=${encodeURIComponent(`https://www.youtube.com/watch?v=${video.id}`)}`}
              >
                Create from this video{' '}
                <ArrowUpRight size={16} aria-hidden="true" />
              </Link>
            </article>
          ))}
        </div>
      ) : (
        <div className="video-feed-empty" role="status">
          {isLoading ? (
            <RefreshCw
              size={24}
              className="video-loading-icon"
              aria-hidden="true"
            />
          ) : (
            <SearchX size={28} aria-hidden="true" />
          )}
          <h3>
            {isLoading
              ? 'Finding fresh inspiration…'
              : query || topic !== 'All videos'
                ? 'No matching videos'
                : 'Fresh picks are taking a moment'}
          </h3>
          <p>
            {query || topic !== 'All videos'
              ? 'Try a different search or topic.'
              : 'You can still paste any YouTube link above or explore the cached sample below.'}
          </p>
          {!isLoading && (
            <button
              type="button"
              className="uvai-btn uvai-btn-secondary"
              onClick={() => {
                setTopic('All videos');
                void mutate();
              }}
            >
              {query ? 'Refresh feed' : 'Try again'}
            </button>
          )}
        </div>
      )}
      {(data?.partial || error) && (
        <p className="video-feed-notice" role="status">
          Some video sources are unavailable. Showing only the sources we could
          retrieve.
        </p>
      )}
    </section>
  );
}
