import 'server-only';

import { createHash } from 'node:crypto';
import { unstable_cache } from 'next/cache';
import { XMLParser, XMLValidator } from 'fast-xml-parser';
import { z } from 'zod';

export const FEED_REFRESH_SECONDS = 24 * 60 * 60;
const MAX_VIDEO_AGE_MS = 7 * FEED_REFRESH_SECONDS * 1000;

export const VIDEO_SOURCES = [
  { channelId: 'UCddiUEpeqJcYeBxX1IVBKvQ', channel: 'The Verge', topic: 'Tech' },
  { channelId: 'UCvJJ_dzjViJCoLf5uKUTwoA', channel: 'CNBC', topic: 'Business' },
  { channelId: 'UCbfYPyITQ-7l4upoX8nvctg', channel: 'Two Minute Papers', topic: 'AI' },
] as const;

type VideoSource = (typeof VIDEO_SOURCES)[number];

export interface HomeVideo {
  id: string;
  title: string;
  channel: string;
  topic: VideoSource['topic'];
  publishedAt: string;
}

export interface HomeVideoFeed {
  videos: HomeVideo[];
  partial: boolean;
  delayed: boolean;
}

const entrySchema = z.object({
  'yt:videoId': z.string().regex(/^[A-Za-z0-9_-]{11}$/),
  title: z.string().trim().min(1).max(500),
  published: z.iso.datetime({ offset: true }),
});

export function parseVideoFeed(xml: string, source: VideoSource): HomeVideo[] {
  if (xml.length > 512_000 || /<!DOCTYPE|<!ENTITY/i.test(xml) || XMLValidator.validate(xml) !== true) {
    throw new Error('Invalid video feed');
  }
  const parser = new XMLParser({
    ignoreAttributes: true,
    parseTagValue: false,
    isArray: (_name, path) => path === 'feed.entry',
  });
  const parsed = z.object({
    feed: z.object({
      // YouTube omits the UC prefix on the feed-level channel ID, but not entries.
      'yt:channelId': z.enum([source.channelId, source.channelId.slice(2)]),
      entry: z.array(z.unknown()).default([]),
    }),
  }).parse(parser.parse(xml));

  return parsed.feed.entry.flatMap((entry) => {
    const result = entrySchema.safeParse(entry);
    if (!result.success) return [];
    return [{
      id: result.data['yt:videoId'],
      title: result.data.title,
      channel: source.channel,
      topic: source.topic,
      publishedAt: new Date(result.data.published).toISOString(),
    }];
  });
}

export function selectDailyVideos(videos: HomeVideo[], now: Date): HomeVideo[] {
  const seen = new Set<string>();
  const recent = videos
    .filter((video) => {
      const age = now.getTime() - Date.parse(video.publishedAt);
      return age >= 0 && age <= MAX_VIDEO_AGE_MS;
    })
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .filter((video) => {
      if (seen.has(video.id)) return false;
      seen.add(video.id);
      return true;
    });
  const latestByTopic = VIDEO_SOURCES.flatMap(({ topic }) =>
    recent.filter((video) => video.topic === topic).slice(0, 3),
  );
  // A stable daily shuffle avoids hydration changes and keeps busy channels from dominating.
  const day = now.toISOString().slice(0, 10);
  const rank = (id: string) => createHash('sha256').update(`${day}:${id}`).digest('hex');
  return latestByTopic.sort((a, b) => rank(a.id).localeCompare(rank(b.id)));
}

const getChannelVideos = unstable_cache(
  async (source: VideoSource) => {
    const response = await fetch(
      `https://www.youtube.com/feeds/videos.xml?channel_id=${source.channelId}`,
      { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(8_000) },
    );
    if (!response.ok) throw new Error('Video source unavailable');
    const videos = parseVideoFeed(await response.text(), source);
    return { videos, fetchedAt: Date.now() };
  },
  ['homepage-channel-videos-v1'],
  { revalidate: FEED_REFRESH_SECONDS },
);

export async function getHomeVideoFeed(): Promise<HomeVideoFeed> {
  const results = await Promise.allSettled(VIDEO_SOURCES.map((source) => getChannelVideos(source)));
  const available = results.flatMap((result) => result.status === 'fulfilled' ? [result.value] : []);
  if (!available.length) throw new Error('Video sources unavailable');
  const now = new Date();
  return {
    videos: selectDailyVideos(available.flatMap((source) => source.videos), now),
    partial: available.length < VIDEO_SOURCES.length,
    delayed: available.some((source) => now.getTime() - source.fetchedAt > FEED_REFRESH_SECONDS * 1000),
  };
}
