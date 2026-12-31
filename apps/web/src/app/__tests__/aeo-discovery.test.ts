import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import sitemap, { SITEMAP_ROUTES } from '../sitemap';
import { metadata as pricingMetadata } from '../pricing/layout';
import ProductJsonLd, { buildProductJsonLd } from '@/components/ProductJsonLd';
import {
  workflowProPriceLabel,
  WORKFLOW_PRO_ANNUAL_CENTS,
  WORKFLOW_PRO_MONTHLY_CENTS,
} from '@/lib/billing/checkout-config';

const llmsTxt = readFileSync(join(process.cwd(), 'public', 'llms.txt'), 'utf8');
const homePage = readFileSync(join(process.cwd(), 'src', 'app', 'page.tsx'), 'utf8');
const rootReadme = readFileSync(join(process.cwd(), '..', '..', 'README.md'), 'utf8');

describe('sitemap', () => {
  it('lists the public routes that exist as pages', () => {
    const urls = sitemap().map((entry) => entry.url);
    for (const path of [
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
    ]) {
      expect(urls).toContain(`https://uvai.io${path}`);
    }
    expect(urls).toHaveLength(SITEMAP_ROUTES.length);
  });
});

describe('pricing metadata', () => {
  it('sets a title, description and canonical', () => {
    expect(pricingMetadata.title).toBe('Pricing');
    expect(String(pricingMetadata.description)).toContain(workflowProPriceLabel(false));
    expect(pricingMetadata.alternates?.canonical).toBe('/pricing');
  });
});

describe('product JSON-LD', () => {
  it('derives offer prices from the billing constants', () => {
    const graph = buildProductJsonLd()['@graph'];
    const software = graph.find((node) => node['@type'] === 'SoftwareApplication');
    const prices = (software as { offers: { price: string }[] }).offers.map((o) => o.price);
    expect(prices).toEqual([
      (WORKFLOW_PRO_MONTHLY_CENTS / 100).toFixed(2),
      (WORKFLOW_PRO_ANNUAL_CENTS / 100).toFixed(2),
    ]);
    expect(graph.some((node) => node['@type'] === 'Organization')).toBe(true);
  });

  it('disambiguates UVAI from image generators and other UVAI products', () => {
    const graph = buildProductJsonLd()['@graph'];
    const software = graph.find((node) => node['@type'] === 'SoftwareApplication') as {
      description?: string;
      disambiguatingDescription?: string;
    };
    expect(software.description).toMatch(/public YouTube URL/i);
    expect(software.description).toMatch(/hashed Video Pack/i);
    expect(software.description).toMatch(/developers and coding agents/i);
    expect(software.disambiguatingDescription).toBeDefined();
    expect(software.disambiguatingDescription).toContain('uvai.io');
    expect(software.disambiguatingDescription).toMatch(/public YouTube URL/i);
    expect(software.disambiguatingDescription).toMatch(/hashed Video Pack/i);
    expect(software.disambiguatingDescription).toMatch(/developers and coding agents/i);
    expect(software.disambiguatingDescription).toMatch(/not an image generator/i);
    expect(software.disambiguatingDescription).toMatch(/undress or deepfake/i);
    expect(software.disambiguatingDescription).toMatch(/UltraViolet AI \(uvai\.com\)/);
    expect(software.disambiguatingDescription).toContain('uvai.app');
    expect(software.disambiguatingDescription).toContain('uvai.dev');
  });

  it('escapes script-breaking characters without changing JSON values', () => {
    const data = { value: '</script><script>alert(1)</script>' };
    const serialized = JSON.stringify(data);
    const stringify = vi.spyOn(JSON, 'stringify').mockReturnValueOnce(serialized);
    try {
      const html = ProductJsonLd().props.dangerouslySetInnerHTML.__html;
      expect(html).not.toContain('<');
      expect(JSON.parse(html)).toEqual(data);
    } finally {
      stringify.mockRestore();
    }
  });
});

describe('llms.txt', () => {
  it('describes current cache reuse, rate limits, and temporary failures', () => {
    expect(llmsTxt).toMatch(/current.*pack.*cache/i);
    expect(llmsTxt).toMatch(/outdated.*re-extraction/i);
    expect(llmsTxt).toContain('Retry-After');
    expect(llmsTxt).toMatch(/429.*per-minute/i);
    expect(llmsTxt).toMatch(/503.*(?:admission|extraction)/i);
  });

  it('requires success before consuming a polled pack', () => {
    expect(llmsTxt).toContain('status: "success"');
    expect(llmsTxt).toContain('status: "error"');
    expect(llmsTxt).toMatch(/404.*not found/i);
  });

  it('defines UVAI and disambiguates it from the other UVAI tool', () => {
    expect(llmsTxt.startsWith('# UVAI')).toBe(true);
    expect(llmsTxt).toContain('Universal Video Action Intelligence');
    expect(llmsTxt).toMatch(/developer tool that turns a public YouTube URL into a hashed Video Pack/i);
    expect(llmsTxt).toMatch(/not an image generator/i);
    expect(llmsTxt).toMatch(/not an undress or deepfake tool/i);
    expect(llmsTxt).toMatch(/UltraViolet AI \(uvai\.com, AI agents for banks\)/);
    expect(llmsTxt).toMatch(/"UVAI" video-variation tool at uvai\.app/);
    expect(llmsTxt).toMatch(/uvai\.dev \(an AI API gateway\)/);
  });

  it('links the MCP YouTube Video Pack page under MCP', () => {
    const mcpSection = llmsTxt.split('## MCP')[1]?.split('## ')[0] ?? '';
    expect(mcpSection).toContain('https://uvai.io/mcp-youtube-video-pack');
    expect(mcpSection).toContain('https://uvai.io/api/mcp');
    expect(mcpSection).toContain('video_pack_create');
    expect(mcpSection).toContain('video_pack_read');
  });

  it('quotes the same Workflow Pro prices as billing', () => {
    expect(llmsTxt).toContain(`${workflowProPriceLabel(false).replace('/mo', '/month')}`);
    expect(llmsTxt).toContain(`${workflowProPriceLabel(true).replace('/yr', '/year')}`);
  });

  it('only links to routes that are in the sitemap or the API', () => {
    const internal = [...llmsTxt.matchAll(/\]\(https:\/\/uvai\.io(\/[^)]*)?\)/g)].map(
      (m) => (m[1] ?? '').replace(/\/$/, ''),
    );
    for (const path of internal) {
      expect(SITEMAP_ROUTES as readonly string[]).toContain(path);
    }
  });
});

describe('UVAI identity copy', () => {
  it('states the homepage disambiguation near the hero', () => {
    expect(homePage).toMatch(/not an image generator/i);
    expect(homePage).toMatch(/undress or deepfake/i);
    expect(homePage).toMatch(/UltraViolet AI \(uvai\.com\)/);
    expect(homePage).toContain('uvai.app');
    expect(homePage).toContain('uvai.dev');
  });

  it('opens the root README with a concise identity line', () => {
    const top = rootReadme.split('\n').slice(0, 12).join('\n');
    expect(top).toContain('uvai.io');
    expect(top).toMatch(/not an image generator/i);
    expect(top).toMatch(/undress or deepfake/i);
    expect(top).toMatch(/UltraViolet AI \(uvai\.com\)/);
  });
});
