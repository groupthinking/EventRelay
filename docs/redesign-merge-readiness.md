# Redesign merge-readiness regression procedure

PR #3009 composes Home through `VideoLibrary` and shares `VideoAppShell` on
pricing and API docs. Legal pages retain the legacy rail. Test rendered Home
markup rather than requiring its heading to be in the route's source file.
Keep the visible proposed-work disclaimer and cached-sample limitations.

## Offline checks

From the repository root, run:

```sh
npm ci
npm run test --workspace apps/web
npm run type-check --workspace apps/web
npm run lint --workspace apps/web
node --check apps/web/scripts/load-development-auth-env.cjs
git diff --check
```

For a focused regression run, use the web workspace's Vitest on
`landing-style-safety`, `home-sell-surface`, `uvai-surface-unification`,
`Nav.template`, and `test-env-isolation` tests. The environment regression
must cover both directions of Google client ID and secret aliases (#3010),
preserve injected values, and leave production/test loading disabled.
Do not weaken quota, billing, source-identity, or provider-failure checks.

## Preview acceptance

Verify the exact published head's preview, not an older branch alias:

- Walk Home, Studio's cached sample, pricing, and API docs in light and dark
  themes at 720, 1440, and 1920 CSS pixels. Scroll Home to its disclaimer.
- On the sample's Agent tab, use **Draft app blueprint**. Wait for actual
  generated content; a ready deployment or a routed request alone is not proof.
- Confirm `/api/chat` returned 200 for that preview's request and inspect the
  generated answer. This verifies live drafting from a cached pack, not new
  extraction, app execution, deployment, outreach, or booking.
- Follow `apps/web/AGENTS.md`'s continuous screen-recording gate before full
  visual sign-off. Screenshots alone do not satisfy that gate.
- A real Google OAuth round trip remains separate from alias-precedence tests;
  do not claim sign-in is verified from unit tests.

Keep the PR draft if required checks or acceptance evidence remain incomplete.
Do not bypass a failing gate or replace `main` with the feature branch.
