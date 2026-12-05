import { getHomeVideoFeed } from '@/lib/home-video-feed';

export async function GET() {
  try {
    const feed = await getHomeVideoFeed();
    return Response.json(feed, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return Response.json(
      { error: 'The video feed is temporarily unavailable. Please try again.' },
      { status: 503, headers: { 'Cache-Control': 'no-store', 'Retry-After': '60' } },
    );
  }
}
