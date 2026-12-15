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

describe('UVAI is one product surface', () => {
  it('keeps Home as a sell page and Studio as the sole workbench', () => {
    const home = readSource('app/page.tsx');
    const studio = readSource('app/studio/page.tsx');
    const shell = readSource('app/studio/StudioShell.tsx');
    expect(home).not.toContain('OneLoopStudio');
    expect(studio).toContain('StudioShell');
    expect(studio).not.toContain('OneLoopStudio');
    expect(shell).toContain('OneLoopStudio');
    expect(home).not.toContain("redirect('/dashboard')");
  });

  it('does not link the studio footer or primary nav to the retired library', () => {
    const nav = readSource('components/Nav.tsx');
    const studio = readSource('components/OneLoopStudio.tsx');
    expect(nav).not.toContain("href: '/dashboard'");
    expect(nav).toContain("href: '/'");
    expect(nav).toContain("label: 'Home'");
    expect(nav).toContain("href: '/studio'");
    expect(nav).toContain("label: 'Studio'");
    expect(nav).not.toContain("href: '/features'");
    expect(nav).toContain("href: '/pricing'");
    expect(studio).not.toContain('href="/dashboard"');
    // Site shell collapse: activity rail drives sections — no dual deliverable tabs.
    const output = readSource('components/studio/StudioIdeOutput.tsx');
    expect(output).toContain('SECTION_LABELS');
    expect(output).toContain("preview: 'Preview'");
    expect(output).toContain("tasks: 'Proposed tasks'");
    expect(output).toContain("code: 'Code & Spec'");
    expect(output).toContain("transcript: 'Transcript'");
    expect(output).not.toContain('studio-ide-output-tablist');
    expect(output).not.toContain("{ id: 'lingo',");
    expect(output).not.toContain("{ id: 'signals',");
  });

  it('308s /dashboard, /app, and /prototype into the canonical workbench', () => {
    const config = readWebFile('next.config.js');
    expect(config).toContain("source: '/dashboard'");
    expect(config).toContain("destination: '/studio'");
    expect(config).toContain("source: '/dashboard/:path*'");
    expect(config).toContain("source: '/app'");
    expect(config).toContain("source: '/prototype'");
    expect(config).toContain('permanent: true');
    expect(config).not.toMatch(/source: '\/app'[\s\S]{0,80}destination: '\/'/);
    expect(config).not.toMatch(/source: '\/prototype'[\s\S]{0,80}destination: '\/'/);
  });

  it('points sell-page CTAs at Home or Studio, not a second skin', () => {
    const config = readWebFile('next.config.js');
    const pricing = readSource('app/pricing/page.tsx');
    const nav = readSource('components/Nav.tsx');
    expect(config).toContain("source: '/features'");
    expect(config).toMatch(/source: '\/features'[\s\S]{0,200}destination: '\/'/);
    expect(pricing).toContain("from '@/components/VideoAppShell'");
    expect(pricing).toContain('<VideoAppShell>');
    expect(pricing).not.toContain('href="/dashboard"');
    // Orphaned landing/ components deleted per product direction (2026-10-07).
    // Pricing shares the video workspace shell; legacy Nav remains for legal pages.
    expect(nav).not.toContain('href="/dashboard"');
    expect(nav).toContain("href: '/studio'");
  });

  it('keeps stack-check unlock on the same OneLoopStudio page', () => {
    const studio = readSource('components/OneLoopStudio.tsx');
    expect(studio).toContain('packFormation.checks');
    // Cut 6: SOP check-off UI deleted; completedChecks stays an empty list for hold helpers.
    expect(studio).toContain('completedChecks');
    expect(studio).not.toContain('setCompletedChecks');
    expect(studio).not.toMatch(/window\.location\.(href|assign).*dashboard/);
    expect(studio).not.toMatch(/router\.push\(['"`]\/dashboard/);
  });

  it('does not hold anonymous Ship behind non-runnable stack checks', () => {
    const studio = readSource('components/OneLoopStudio.tsx');
    expect(studio).toContain("deployHoldReason(linkedSop, completedChecks, 'anonymous'");
    expect(studio).toContain('activatedHoldStacks: capabilityPackManifest.holdStacks');
    expect(studio).toContain('stackCheckStatus');
    expect(studio).toContain('stackCheckStatusLabel');
    expect(studio).toContain('studioShipCta');
    expect(studio).toContain('data-testid="studio-ide-ship"');
    expect(studio).not.toContain('href="/ship"');
    expect(studio).toContain('studio-deploy-button');
    expect(studio).toContain('StudioGateReceiptCard');
    expect(studio).not.toMatch(/studio-ide-ship[\s\S]{0,200}disabled=\{[^}]*holdReason/);
  });
});
