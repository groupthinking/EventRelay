// @vitest-environment jsdom

import { describe, expect, it, vi } from 'vitest';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import FaqJsonLd from '@/components/marketing/FaqJsonLd';
import Footer from '@/components/Footer';
import BuyerPage, { metadata as buyerMetadata } from '../youtube-to-agent-tasks/page';
import ComparePage, { metadata as compareMetadata } from '../compare/youextractor/page';
import McpPage, { metadata as mcpMetadata } from '../mcp-youtube-video-pack/page';
import { SITEMAP_ROUTES } from '../sitemap';

vi.mock('next/navigation', () => ({ usePathname: () => '/' }));

describe('content pages', () => {
  it.each([
    ['/youtube-to-agent-tasks', buyerMetadata],
    ['/compare/youextractor', compareMetadata],
    ['/mcp-youtube-video-pack', mcpMetadata],
  ])('%s has a canonical, description and is indexable', (route, meta) => {
    expect(meta.alternates?.canonical).toBe(route);
    expect(String(meta.description).length).toBeGreaterThan(50);
    expect(meta.robots).toMatchObject({ index: true, follow: true });
    expect(SITEMAP_ROUTES as readonly string[]).toContain(route);
  });

  it.each([
    ['/youtube-to-agent-tasks', buyerMetadata],
    ['/compare/youextractor', compareMetadata],
    ['/mcp-youtube-video-pack', mcpMetadata],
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

  it('escapes FAQ JSON-LD script delimiters without changing its data', () => {
    const items = [{ question: 'Is <script> safe?', answer: '</script><img src=x>' }];
    const html = renderToStaticMarkup(createElement(FaqJsonLd, { items }));
    const json = html.match(/<script type="application\/ld\+json">(.*)<\/script>/)?.[1];
    expect(json).toBeDefined();
    expect(json).not.toContain('<');
    expect(JSON.parse(json!)).toMatchObject({
      mainEntity: [{ name: items[0].question, acceptedAnswer: { text: items[0].answer } }],
    });
  });

  it('describes pack response states, identity and optional evidence accurately', () => {
    const text = renderToStaticMarkup(createElement(BuyerPage));
    expect(text).toContain('short-window throttling');
    expect(text).toContain('Retry-After');
    expect(text).toContain('source identity');
    expect(text).toContain('grounded_spec.contentHash');
    expect(text).toContain('status: error');
    expect(text).toContain('status: available');
    expect(text).toContain('Review tasks missing citations or checks');
  });

  it('limits the API FAQ cache promise to current ready packs', () => {
    const html = renderToStaticMarkup(createElement(BuyerPage));
    const document = new DOMParser().parseFromString(html, 'text/html');
    const script = document.querySelector('script[type="application/ld+json"]')?.textContent;
    expect(script).toBeDefined();
    const faq = JSON.parse(script!);
    const answer = faq.mainEntity.find(
      (item: { name: string }) => item.name === 'Does the API need a key?',
    ).acceptedAnswer.text;
    expect(answer).toContain('A current ready pack is returned from cache');
    expect(answer).toContain('outdated packs can require quota-controlled re-extraction');
    expect(answer).toContain('Retry-After');
    expect(answer).toContain('HTTP 503');
    expect(answer).not.toContain('A video that has already been extracted returns from cache');
    const question = Array.from(document.querySelectorAll('dt')).find(
      (item) => item.textContent === 'Does the API need a key?',
    );
    expect(question?.nextElementSibling?.tagName).toBe('DD');
    expect(question?.nextElementSibling?.textContent).toBe(answer);
  });

  it('describes the extraction model and optional task evidence accurately', () => {
    const text = renderToStaticMarkup(createElement(ComparePage));
    expect(text).toContain('Gemini 3.8 Flash');
    expect(text).not.toContain('Vercel AI Gateway');
    expect(text).toContain('when available');
  });

  it('documents the live Video Pack MCP endpoint, tools, auth, and admission gate', () => {
    const text = renderToStaticMarkup(createElement(McpPage));
    expect(text).toContain('https://uvai.io/api/mcp');
    expect(text).toContain('video_pack_create');
    expect(text).toContain('video_pack_read');
    expect(text).toContain('Streamable HTTP');
    expect(text).toContain('EVENTRELAY_API_KEY');
    expect(text).toContain('x-api-key');
    expect(text).toContain('Authorization: Bearer');
    expect(text).toMatch(/same admission gate as POST \/api\/video\/pack/i);
    expect(text).toContain('video_url');
    expect(text).toMatch(/Public YouTube videos only/i);
    expect(text).toMatch(/Checks are proposed and stay unrun until they are run/i);
  });

  it('links the MCP YouTube Video Pack page from the compact footer', () => {
    const html = renderToStaticMarkup(createElement(Footer));
    expect(html).toContain('href="/mcp-youtube-video-pack"');
  });
});
