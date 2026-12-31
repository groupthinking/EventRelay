import type { MetadataRoute } from 'next';
import { SITE_URL } from '@/lib/site';

export const SITEMAP_ROUTES = [
  '',
  '/studio',
  '/projects',
  '/pricing',
  '/docs/api',
  '/privacy',
  '/terms',
  '/youtube-to-agent-tasks',
  '/compare/youextractor',
  '/mcp-youtube-video-pack',
] as const;

export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  return SITEMAP_ROUTES.map((path) => ({
    url: `${SITE_URL}${path}`,
    lastModified: now,
    changeFrequency: 'weekly' as const,
    priority: path === '' ? 1.0 : 0.7,
  }));
}
