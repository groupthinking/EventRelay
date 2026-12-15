import { readFileSync, existsSync } from 'node:fs';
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

describe('Site shell collapse (Paper §5)', () => {
  it('Home never gates LiveOnRamp, ProjectWorkspaceHome, or ?shell= product switch', () => {
    const home = readSource('app/page.tsx');
    expect(home).toContain('VideoLibrary');
    expect(readSource('components/home/VideoLibrary.tsx')).toContain('HomePasteForm');
    expect(readSource('components/VideoAppShell.tsx')).toContain('href="/pricing"');
    expect(home).not.toMatch(/from ['"]@\/components\/home\/LiveOnRamp['"]/);
    expect(home).not.toMatch(/from ['"]@\/components\/home\/ProjectWorkspaceHome['"]/);
    expect(home).not.toContain('liveStudio');
    expect(home).not.toContain('projectWorkspace');
    expect(home).not.toContain('params.shell');
    expect(home).not.toContain('shell=');
  });

  it('Studio always mounts StudioIdeShell without live/classic layout fork', () => {
    const studio = readSource('app/studio/page.tsx');
    const shell = readSource('app/studio/StudioShell.tsx');
    const workbench = readSource('components/OneLoopStudio.tsx');
    expect(studio).toContain('StudioShell');
    expect(studio).not.toContain('liveStudio');
    expect(studio).not.toContain('layout');
    expect(studio).not.toContain('shell');
    expect(shell).toContain('OneLoopStudio');
    expect(shell).not.toContain('layout');
    expect(workbench).toContain('StudioIdeShell');
    expect(workbench).not.toContain('LiveStudioWorkspace');
    expect(workbench).not.toContain("layout === 'live'");
    expect(workbench).not.toContain('StudioLayout');
  });

  it('does not keep retired liveStudio or projectWorkspace flags', () => {
    const flags = readSource('flags.ts');
    expect(flags).toContain('customBadge');
    expect(flags).not.toMatch(/\bliveStudio\b/);
    expect(flags).not.toMatch(/\bprojectWorkspace\b/);
    expect(flags).not.toContain("key: 'live-studio'");
    expect(flags).not.toContain("key: 'project-workspace'");
    expect(flags).not.toContain("process.env.VERCEL_ENV !== 'production'");
  });

  it('retargets /features to / without ?shell=classic', () => {
    const config = readWebFile('next.config.js');
    expect(config).toContain("source: '/features'");
    expect(config).toMatch(/source: '\/features'[\s\S]{0,160}destination: '\/'/);
    expect(config).not.toContain('/?shell=classic');
  });

  it('keeps legacy 308s into /studio and preserves /projects untouched', () => {
    const config = readWebFile('next.config.js');
    expect(config).toContain("source: '/dashboard'");
    expect(config).toContain("destination: '/studio'");
    expect(config).toContain("source: '/app'");
    expect(config).toContain("source: '/prototype'");
    expect(existsSync(join(webSrc, 'app/projects'))).toBe(true);
  });

  it('Studio activity rail is sole in-Studio nav — no deliverable tablist dual-nav', () => {
    const output = readSource('components/studio/StudioIdeOutput.tsx');
    const shell = readSource('components/studio/StudioIdeShell.tsx');
    const workbench = readSource('components/OneLoopStudio.tsx');
    const workbenchCss = readWebFile('src/styles/studio-workbench.css');
    expect(shell).toContain('aria-label="Build workspace views"');
    expect(shell).toContain('data-shell="video-first"');
    expect(shell).toContain('aria-label="Source video and evidence"');
    expect(readSource('components/VideoAppShell.tsx')).toContain('href="/pricing"');
    expect(shell).not.toContain('href="/#get-pro"');
    expect(workbench).toContain("setActivityMode('video')");
    expect(workbenchCss).toContain(
      "[data-testid='studio-ide-video-pane'] .studio-player-frame.aspect-video[data-fit='true']",
    );
    expect(workbenchCss).toMatch(
      /\[data-fit='true'\][^{]*\{[^}]*width:\s*min\(100%,\s*calc\(\(100dvh - 96px\) \* 16 \/ 9\)\)/,
    );
    expect(output).not.toContain('studio-ide-output-tablist');
    expect(output).not.toContain("label: 'Preview'");
    expect(output).not.toContain("label: 'Tasks & Tools'");
    expect(output).toContain('studio-ide-output-section-label');
    expect(output).toContain('SECTION_LABELS');
  });

  it('retires Build-live / Verify live / Generate preview claim path', () => {
    const output = readSource('components/studio/StudioIdeOutput.tsx');
    const workbench = readSource('components/OneLoopStudio.tsx');
    expect(output).not.toContain('onBuildLive');
    expect(output).not.toContain('Verify live');
    expect(output).not.toContain('Generate preview');
    expect(output).not.toContain('studio-ide-preview-verify');
    expect(output).not.toContain('studio-ide-preview-build-cta');
    expect(workbench).not.toContain('verifyPackBuildLive');
    expect(workbench).not.toContain('studio-pack-build-live-result');
    expect(workbench).not.toContain('studio-build-live-failure');
    expect(workbench).toContain('studio-deploy-button');
    expect(workbench).toContain('StudioGateReceiptCard');
  });

  it('Preview deep-links hosted /d/{videoId} read-only without Build-live sell', () => {
    const output = readSource('components/studio/StudioIdeOutput.tsx');
    expect(output).toContain("'/d/' + encodeURIComponent(resolvedVideoId)");
    expect(output).toContain('Open video analysis');
    expect(output).toContain('Hosted');
    expect(output).not.toMatch(/Build live/i);
  });

  it('deletes orphan HomeProCheckout and Live/ProjectWorkspace Home forks', () => {
    expect(existsSync(join(webSrc, 'components/home/HomeProCheckout.tsx'))).toBe(false);
    expect(existsSync(join(webSrc, 'components/home/LiveOnRamp.tsx'))).toBe(false);
    expect(existsSync(join(webSrc, 'components/home/ProjectWorkspaceHome.tsx'))).toBe(false);
    expect(existsSync(join(webSrc, 'components/studio/live/LiveStudioWorkspace.tsx'))).toBe(false);
    expect(existsSync(join(webSrc, 'lib/use-progressive-count.ts'))).toBe(false);
    expect(existsSync(join(webSrc, 'lib/live-studio-dispatch.ts'))).toBe(false);
    expect(existsSync(join(webSrc, 'lib/live-studio-tasks.ts'))).toBe(false);
    expect(existsSync(join(webSrc, 'styles/project-workspace-home.css'))).toBe(false);
  });

  it('keeps locked Workflow Pro prices and does not invent hire-agent grids', () => {
    const home = readSource('app/page.tsx');
    const pricing = readSource('app/pricing/page.tsx');
    const workbench = readSource('components/OneLoopStudio.tsx');
    expect(pricing).toContain('workflowProPriceLabel');
    expect(pricing).toContain('$199');
    expect(home).not.toContain('workflowProPriceLabel');
    expect(home).not.toContain('$19/mo');
    expect(home).not.toContain('$180');
    expect(pricing).toContain('ProCheckoutButton');
    expect(workbench).not.toMatch(/hire.?agent/i);
    expect(workbench).not.toMatch(/persona grid/i);
  });
});
