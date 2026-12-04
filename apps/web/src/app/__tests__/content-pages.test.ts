import { describe, expect, it } from 'vitest';
import { metadata as buyerMetadata } from '../youtube-to-agent-tasks/page';
import { metadata as compareMetadata } from '../compare/youextractor/page';
import { SITEMAP_ROUTES } from '../sitemap';

describe('content pages', () => {
  it.each([
    ['/youtube-to-agent-tasks', buyerMetadata],
    ['/compare/youextractor', compareMetadata],
  ])('%s has a canonical, description and is indexable', (route, meta) => {
    expect(meta.alternates?.canonical).toBe(route);
    expect(String(meta.description).length).toBeGreaterThan(50);
    expect(meta.robots).toMatchObject({ index: true, follow: true });
    expect(SITEMAP_ROUTES as readonly string[]).toContain(route);
  });

  it.each([
    ['/youtube-to-agent-tasks', buyerMetadata],
    ['/compare/youextractor', compareMetadata],
  ])('%s has route-specific social metadata', (route, meta) => {
    expect(meta.openGraph).toMatchObject({
      type: 'website',
      locale: 'en_US',
      siteName: 'UVAI',
      url: `https://uvai.io${route}`,
      title: meta.title,
      description: meta.description,
    });
    expect(meta.twitter).toMatchObject({
      card: 'summary_large_image',
      creator: '@groupthinking',
      title: meta.title,
      description: meta.description,
    });
  });
});
