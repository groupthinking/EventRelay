import { vercelAdapter } from '@flags-sdk/vercel';
import { flag } from 'flags/next';

export const customBadge = flag<boolean>({
  key: 'custom-badge',
  defaultValue: false,
  adapter: vercelAdapter(),
  description: 'Show a Vercel Flags-powered badge on the UVAI homepage',
});

/**
 * Retired by Site shell collapse — StudioIdeShell is the only Studio shell.
 * Kept as a hard-off flag so a stale Vercel Flags toggle cannot revive the Live fork.
 */
export const liveStudio = flag<boolean>({
  key: 'live-studio',
  defaultValue: false,
  adapter: vercelAdapter(),
  description:
    'RETIRED: Live Studio / LiveOnRamp product fork removed. Always treat as off.',
});

/**
 * Hard-gated off for Site shell collapse Home. /projects AppShell remains a
 * follow-on cut; this flag must not revive ProjectWorkspaceHome on `/`.
 */
export const projectWorkspace = flag<boolean>({
  key: 'project-workspace',
  defaultValue: false,
  adapter: vercelAdapter(),
  description:
    'Hard-gated off: ProjectWorkspaceHome removed from `/`. /projects follow-on is separate.',
});
