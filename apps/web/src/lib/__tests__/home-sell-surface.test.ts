import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const webRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const webSrc = join(webRoot, 'src');

function readSource(relativePath: string) {
  return readFileSync(join(webSrc, relativePath), 'utf8');
}

function readWebFile(relativePath: string) {
  return readFileSync(join(webRoot, relativePath), 'utf8');
}

describe('Home is a sell page; Studio is the workbench', () => {
  it('does not mount OneLoopStudio or the Loading studio fallback on /', () => {
    const home = readSource('app/page.tsx');
    expect(home).not.toContain('OneLoopStudio');
    expect(home).not.toContain('Loading studio');
    expect(home).toContain('VideoLibrary');
    const library = readSource('components/home/VideoLibrary.tsx');
    expect(library).toContain('Your next big thing is in a video.');
    expect(library).toContain('Not a live extraction or a deployed app.');
    expect(library).toContain('HomePasteForm');
    expect(home).not.toContain('$199');
    expect(home).not.toContain('HomeProCheckout');
    expect(readSource('components/VideoAppShell.tsx')).toContain('href="/pricing"');
    expect(home).not.toContain('workflowProPriceLabel');
    expect(home).not.toContain('$19/mo');
    expect(home).not.toContain('$180');
  });

  it('presents a responsive YouTube URL-to-Studio conversion hierarchy', () => {
    const home = readSource('app/page.tsx');

    expect(home).toContain('VideoLibrary');
    const library = readSource('components/home/VideoLibrary.tsx');
    expect(library).toContain('Review the evidence. Tasks are proposals, not completed work.');
    expect(library).toContain('/sample-pack/auJzb1D-fag/178.jpg');
    expect(library).toContain('href="/studio?sample=1"');
    expect(library).toContain('HomePasteForm');
    expect(readSource('components/VideoAppShell.tsx')).toContain('href="/pricing"');
  });

  it('does not claim arbitrary-video production E2E or a guaranteed transcript', () => {
    const home = readSource('app/page.tsx');
    const nav = readSource('components/Nav.tsx');
    const layout = readSource('app/layout.tsx');
    const structured = readSource('components/StructuredData.tsx');
    const ogAlt = readSource('app/opengraph-image.tsx');
    const sellCopy = `${home}\n${nav}\n${layout}\n${structured}\n${ogAlt}`;
    expect(readSource('components/home/VideoLibrary.tsx')).toContain('Not a live extraction or a deployed app.');
    expect(readSource('components/studio/StudioLaunchPanel.tsx')).toContain('Nothing publishes, sends, or books automatically.');
    expect(home).not.toContain('turns it into something real');
    expect(home).not.toContain('next move for your approval');
    expect(readSource('components/studio/StudioLaunchPanel.tsx')).toContain('not a verified production deployment');
    expect(layout).toContain('approve each next step');
    expect(structured).toContain('Transcript quality varies by source');
    expect(sellCopy).not.toContain('Ship the work.');
    expect(sellCopy).not.toContain('Not a demo.');
    expect(sellCopy).not.toContain('turns video evidence into useful workflows');
    expect(sellCopy).not.toContain('extract transcript and events');
    expect(sellCopy).not.toContain('verified video evidence');
    expect(sellCopy).not.toContain('verified transcript');
    expect(sellCopy).not.toMatch(/any video/i);
    expect(sellCopy).not.toMatch(/reliable.{0,40}transcript/i);
    expect(sellCopy).not.toMatch(/grounded transcript/i);
  });

  it('keeps the Home URL field labelled, described, announced, and keyboard-visible', () => {
    const paste = readSource('components/home/HomePasteForm.tsx');
    expect(paste).toContain('htmlFor="home-youtube-url"');
    expect(paste).toContain('aria-invalid={Boolean(error)}');
    expect(paste).toContain('aria-describedby={helpId}');
    expect(paste).toContain('id="home-youtube-url-error"');
    expect(paste).toContain('id="home-youtube-url-help"');
    expect(paste).toContain('role="alert"');
    // Focus visibility via .uvai-input CSS (:focus with accent border + ring)
    expect(paste).toContain('uvai-input');
  });

  it('keeps the pricing checkout controls keyboard-visible', () => {
    const button = readSource('components/billing/ProCheckoutButton.tsx');
    expect(button).toContain('focus-visible:ring-2');
  });

  it('keeps the live workbench only on /studio', () => {
    const studio = readSource('app/studio/page.tsx');
    const shell = readSource('app/studio/StudioShell.tsx');
    const workbench = readSource('components/OneLoopStudio.tsx');
    expect(studio).toContain('StudioShell');
    expect(studio).not.toContain('OneLoopStudio');
    expect(shell).toContain('OneLoopStudio');
    expect(workbench).toContain('applyStudioQueryAutoStart');
    expect(workbench).toContain('processVideo');
  });

  it('sends Home paste into /studio?video= after kicking pack emit', () => {
    const paste = readSource('components/home/HomePasteForm.tsx');
    const handoff = readSource('lib/studio-handoff.ts');
    expect(paste).toContain('submitHomePaste');
    expect(paste).toContain('router.push');
    expect(paste).not.toContain('processVideo');
    expect(paste).not.toContain('OneLoopStudio');
    expect(paste).not.toContain('emitVideoPack');
    expect(handoff).toContain('startVideoPackEmit');
    expect(handoff).toContain('submitHomePaste');
  });

  it('prioritizes Home, Studio, and Pricing in the sitemap', () => {
    const sitemap = readSource('app/sitemap.ts');
    expect(sitemap).toContain("'/studio'");
    expect(sitemap).toContain("'/pricing'");
    expect(sitemap).not.toContain("'/features'");
    expect(sitemap).not.toContain("'/playground'");
  });

  it('308s retired marketing surfaces into Home and dashboard skins into Studio', () => {
    const config = readWebFile('next.config.js');
    expect(config).toContain("source: '/features'");
    expect(config).toContain("source: '/playground'");
    expect(config).toMatch(/source: '\/features'[\s\S]*destination: '\/'/);
    expect(config).toMatch(/source: '\/playground'[\s\S]*destination: '\/'/);
    expect(config).toContain("source: '/dashboard'");
    expect(config).toContain("destination: '/studio'");
    expect(config).toContain("source: '/app'");
    expect(config).toContain("source: '/prototype'");
  });

  it('keeps checkout ownership on /pricing and links Get Pro cleanly from Home and Nav', () => {
    const home = readSource('app/page.tsx');
    const button = readSource('components/billing/ProCheckoutButton.tsx');
    const nav = readSource('components/Nav.tsx');
    const pricing = readSource('app/pricing/page.tsx');
    const shipperCss = readSource('styles/home-shipper.css');
    const studioCss = readSource('styles/studio-workbench.css');
    const config = readWebFile('next.config.js');
    expect(home).not.toContain('HomeProCheckout');
    expect(home).not.toContain('id="get-pro"');
    expect(readSource('components/VideoAppShell.tsx')).toContain('href="/pricing"');
    expect(button).toContain("fetch('/api/billing/checkout'");
    expect(button).toContain('turnstileToken');
    expect(nav).toContain('href="/pricing"');
    expect(nav).not.toContain('href="/#get-pro"');
    expect(nav).toContain("href: '/pricing'");
    expect(pricing).toContain('ProCheckoutButton');
    expect(pricing).toContain('Turnstile');
    expect(pricing).not.toContain('billing-surface-markers');
    expect(shipperCss).not.toContain('linear-gradient(135deg, #0f172a');
    expect(studioCss).not.toContain('max-width: 1360px');
    expect(config).not.toMatch(/source: '\/pricing'/);
  });

  it('describes Studio as the YouTube workflow, not the REST catalog', () => {
    const docs = readSource('app/docs/api/page.tsx');
    expect(docs).not.toContain('runs these endpoints');
    expect(docs).toContain('end-to-end YouTube workflow');
    expect(docs).toContain('/api/video/pack');
    expect(docs).toContain('/api/workflows/video-to-actions');
    expect(docs).toContain('Build &amp; Launch Checklist');
    expect(docs).toContain('Download .md');
    expect(docs).toContain('On this page');
  });

  it('shows actual sample output instead of decorative feature tiles or novelty badges', () => {
    const home = readSource('app/page.tsx');
    expect(readSource('components/home/VideoLibrary.tsx')).toContain('/sample-pack/auJzb1D-fag/178.jpg');
    expect(readSource('components/home/VideoLibrary.tsx')).toContain('Cached source analysis');
    expect(home).not.toContain('home-showcase-stage');
    expect(home).not.toContain('home-tile-badge');
    expect(home).not.toContain('NEW · WEBMCP');
  });
});
