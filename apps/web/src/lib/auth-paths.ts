/**
 * Shared auth and rate-limit path policy for middleware/proxy and unit tests.
 * Keep this free of Next.js request types so vitest can import it offline.
 */

/** API routes that must stay reachable without a session when auth is enabled. */
const PUBLIC_API_PREFIXES = [
  '/api/auth', // NextAuth sign-in / callback / csrf / session
  '/api/health', // ops probes (if present)
  // Studio "Act on findings" (WDK B) — public page, durable start + poll.
  // Sibling /api/workflows/* routes stay gated; this prefix is exact-segment.
  '/api/workflows/video-to-actions',
  // App-served keyframe JPEGs — same anonymous surface as GET /api/video/pack.
  // Exact pack path stays exact so /api/video/pack siblings stay gated.
  '/api/video/pack/frames',
] as const;

/** Exact public API paths (prefix match would over-expose siblings). */
const PUBLIC_API_EXACT = new Set([
  '/api/home/videos', // Read-only public channel feed for the homepage carousel.
  // Stripe webhook verifies signature itself — must not require a user session.
  '/api/billing/webhook',
  // Free-tier status + acquisition checkout are pre-login surfaces.
  // Checkout is additionally protected by Turnstile inside the route handler.
  '/api/billing/status',
  '/api/billing/checkout',
  // Post-checkout activation: a brand-new payer has no NextAuth session yet.
  // The route establishes identity from the Stripe checkout sessionId (verified
  // against Stripe / the checkout store), so gating it behind a NextAuth token
  // would 401 legitimate first-time activations. It cannot be forged without a
  // real Stripe session id, so it is safe to keep session-optional here.
  '/api/billing/activate',
  // Returning-user renewal: identity comes from the HMAC-signed billing cookie
  // (or anonymous), not a NextAuth session; it only opens a Stripe checkout, so
  // it is the same pre-payment surface class as /api/billing/checkout.
  '/api/billing/renew',
  // Home paste-URL pack emit + anonymous per-hash/per-video GET.
  // Exact paths so /api/video, /api/video/generate, and a packs listing stay gated.
  '/api/video/pack',
  '/api/v1/video/pack',
  // Video Pack MCP. Session-optional like the pack route. The handler requires
  // EVENTRELAY_API_KEY when that secret is set, and create still passes admission.
  '/api/mcp',
  // Deterministic sandbox emit from a stored pack (no model work).
  '/api/video/sandbox',
  '/api/v1/video/sandbox',
  // Planned assembly receipt from a stored pack (no npm, no model work).
  '/api/video/assemble',
  '/api/v1/video/assemble',
  // Hosted /d pack-grounded chat (#2122): session-optional; proxy AI rate limit + route quota.
  '/api/chat',
  // Workspace ZIP export: session-optional BY DESIGN. The route handler enforces
  // the Pro paywall itself (402 + Stripe checkout URL for non-Pro). Gating it
  // behind a NextAuth session in middleware would 401 anonymous users before
  // they ever see the paywall — the paywall IS the gate, per product direction.
  '/api/workspace/export',
]);

/** Canonical OneLoopStudio workbench. Legacy /dashboard skins redirect here. */
export const CANONICAL_STUDIO_PATH = '/studio';

/**
 * App routes that require a session when NEXTAUTH_SECRET is configured.
 * Product pages (home, studio, pricing) stay public so anonymous
 * pack emit and stack-check unlock do not teleport through login.
 * APIs remain gated via needsAuthentication().
 */
const PROTECTED_PAGE_PREFIXES: readonly string[] = [];

/** Retired library / agents skins — never a second product chrome. */
export function isLegacyDashboardPath(pathname: string): boolean {
  return pathname === '/dashboard' || pathname.startsWith('/dashboard/');
}

/** Keep ?video= (and other query) when folding /dashboard into the studio. */
export function canonicalStudioPath(search = ''): string {
  if (!search) return CANONICAL_STUDIO_PATH;
  return search.startsWith('?')
    ? `${CANONICAL_STUDIO_PATH}${search}`
    : `${CANONICAL_STUDIO_PATH}?${search}`;
}

export function isPublicApiPath(pathname: string): boolean {
  if (PUBLIC_API_EXACT.has(pathname)) return true;
  return PUBLIC_API_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function isProtectedPagePath(pathname: string): boolean {
  return PROTECTED_PAGE_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

export function needsAuthentication(pathname: string): boolean {
  if (pathname.startsWith('/api/')) {
    return !isPublicApiPath(pathname);
  }
  return isProtectedPagePath(pathname);
}

/**
 * Build a same-origin relative callback path for NextAuth.
 * Rejects protocol-relative and absolute external URLs to prevent open redirects.
 */
export function safeCallbackPath(pathname: string, search = ''): string {
  const candidate = `${pathname}${search}`;
  if (!candidate.startsWith('/') || candidate.startsWith('//')) {
    return CANONICAL_STUDIO_PATH;
  }
  // Block backslash tricks and encoded schemes
  if (candidate.includes('\\') || /^\/[a-z]+:/i.test(candidate)) {
    return CANONICAL_STUDIO_PATH;
  }
  return candidate;
}

/** Skip rate limiting for auth handshake traffic (csrf, callback, session). */
export function shouldSkipRateLimit(pathname: string): boolean {
  return pathname === '/api/auth' || pathname.startsWith('/api/auth/');
}

/** Routes backed by model work, metered against the tighter AI budget. */
const AI_ROUTE_PREFIXES = [
  '/api/agents/actions',
  '/api/agents/dispatch',
  '/api/chat',
  '/api/extract-events',
  '/api/realtime',
  '/api/training',
  '/api/transcribe',
  '/api/video',
  '/api/workflows',
] as const;

/**
 * Methods that perform no model work on an otherwise AI-class prefix.
 *
 * `/api/workflows` covers both `POST .../video-to-actions` (starts a run:
 * transcript fetch + action agent, genuinely AI-class) and
 * `GET .../video-to-actions/:runId` (reads stored run state, no model call).
 * Prefix matching alone cannot separate them, so the method has to reach the
 * classifier.
 *
 * This matters more than "one endpoint is metered too tightly", because the
 * rate-limit bucket is keyed by *class*, not by path — every AI prefix shares
 * one `ai:<ip>` counter. A Studio run polls its status ~40x/min against an
 * AI budget defaulting to 12/min, so without this exemption a single run
 * exhausts the shared allowance in ~17s and 429s /api/chat and /api/transcribe
 * along with itself.
 *
 * Deliberately keyed per-prefix rather than exempting GET globally: the other
 * prefixes have no polling client, and a blanket GET exemption would be an
 * abuse vector the moment any of them serves model work over GET.
 */
const AI_ROUTE_METHOD_EXEMPT: Record<string, ReadonlySet<string>> = {
  '/api/agents/actions': new Set(['GET', 'HEAD']),
  '/api/workflows': new Set(['GET', 'HEAD']),
};

/** Identity hash only — not model work. Keep /api/video siblings on the AI budget. */
const IDENTITY_PACK_PATHS = new Set([
  '/api/video/pack',
  '/api/v1/video/pack',
  '/api/video/sandbox',
  '/api/v1/video/sandbox',
  '/api/video/assemble',
  '/api/v1/video/assemble',
]);

/** App-served frame JPEGs are identity-pack bytes, not model work. */
const IDENTITY_PACK_PREFIXES = ['/api/video/pack/frames'] as const;

function isIdentityPackSurface(pathname: string): boolean {
  if (IDENTITY_PACK_PATHS.has(pathname)) return true;
  return IDENTITY_PACK_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

/**
 * Whether a request should be metered against the AI budget rather than the
 * general one.
 *
 * `method` defaults to POST so an omitted argument fails *safe* (stricter
 * limit) rather than silently widening the budget.
 */
export function isAiRoute(pathname: string, method: string = 'POST'): boolean {
  if (pathname === '/api/video/pack' || pathname === '/api/v1/video/pack' || pathname === '/api/mcp') {
    return !new Set(['GET', 'HEAD']).has(method.toUpperCase());
  }
  if (isIdentityPackSurface(pathname)) return false;

  const prefix = AI_ROUTE_PREFIXES.find((candidate) =>
    pathname.startsWith(candidate),
  );
  if (!prefix) return false;

  // The exemption requires a segment boundary, while class membership above
  // keeps its original loose `startsWith`. The asymmetry is deliberate:
  // tightening membership would move routes off the stricter budget, which is
  // a widening this change has no business making. But the exemption *is* the
  // widening, so it must not leak to a route that merely shares the string
  // prefix — `/api/workflows-admin/...` is a different surface than
  // `/api/workflows/...` and stays AI-class.
  const onExemptRoute = pathname === prefix || pathname.startsWith(`${prefix}/`);
  if (!onExemptRoute) return true;

  return !AI_ROUTE_METHOD_EXEMPT[prefix]?.has(method.toUpperCase());
}

/**
 * How the login gate should behave for a given environment.
 *
 * - `enforce`      — NEXTAUTH_SECRET present; validate the session normally.
 * - `misconfigured`— production with no secret: sessions *cannot* be validated,
 *                    so protected routes must fail closed rather than be served
 *                    to anonymous visitors.
 * - `disabled`     — gate intentionally off (local dev, or an explicit opt-out).
 */
export type AuthGateMode = 'enforce' | 'misconfigured' | 'disabled';

function isTruthyFlag(value: string | null | undefined): boolean {
  if (!value) return false;
  return ['1', 'true', 'yes', 'on'].includes(value.trim().toLowerCase());
}

/**
 * Resolve the login-gate mode.
 *
 * Historically this was `!!process.env.NEXTAUTH_SECRET`, which fails *open*: a
 * single missing env var in production silently served /dashboard and every
 * non-public /api/* route to anonymous visitors, with no error (issue #1058).
 *
 * The rollout convenience (app keeps working before OAuth is configured) is
 * preserved for non-production, and remains available in production only as an
 * explicit, auditable declaration via AUTH_ALLOW_UNAUTHENTICATED.
 */
export function resolveAuthGateMode(env: {
  secret?: string | null;
  nodeEnv?: string | null;
  allowUnauthenticated?: string | null;
}): AuthGateMode {
  if (env.secret && env.secret.trim().length > 0) return 'enforce';
  if (isTruthyFlag(env.allowUnauthenticated)) return 'disabled';
  if (env.nodeEnv === 'production') return 'misconfigured';
  return 'disabled';
}

