import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import sitemap, { SITEMAP_ROUTES } from '../sitemap';
import { metadata as pricingMetadata } from '../pricing/layout';
import { buildProductJsonLd } from '@/components/ProductJsonLd';
import {
  workflowProPriceLabel,
  WORKFLOW_PRO_ANNUAL_CENTS,
  WORKFLOW_PRO_MONTHLY_CENTS,
} from '@/lib/billing/checkout-config';

const llmsTxt = readFileSync(join(process.cwd(), 'public', 'llms.txt'), 'utf8');

describe('sitemap', () => {
  it('lists the public routes that exist as pages', () => {
    const urls = sitemap().map((entry) => entry.url);
    for (const path of ['', '/studio', '/projects', '/pricing', '/docs/api', '/privacy', '/terms']) {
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
});

describe('llms.txt', () => {
  it('defines UVAI and disambiguates it from the other UVAI tool', () => {
    expect(llmsTxt.startsWith('# UVAI')).toBe(true);
    expect(llmsTxt).toContain('Universal Video Action Intelligence');
    expect(llmsTxt).toMatch(/not the "UVAI" video-variation tool/);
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
