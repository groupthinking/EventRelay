## 2026-11-22 — Benchmark evidence correction

- Reclassify the three static benchmark examples as unverified fixtures; remove unsupported acquisition dates and latency measurements and prevent their quality gates passing.
- Retain deterministic hash/scaffold coverage and add a regression guard. SOP: `docs/benchmark-evidence-maintenance.md`. Related live-acceptance work: https://github.com/groupthinking/EventRelay/pull/2472 (not completed by this fix).

# Changelog

All notable changes to UVAI / EventRelay are documented in this file.
Format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/);
versioning aims for [SemVer](https://semver.org/).

## [Unreleased]

- Repair redesign merge readiness (#3009): test the rendered Home hierarchy, retain the proposed-work notice, and assert the shared video shell on pricing/API docs. Preserve injected Google credential aliases over monorepo defaults (fixes #3010); production environment loading is unchanged. Regression SOP: [redesign merge readiness](docs/redesign-merge-readiness.md).

### Legacy subscriber recovery follow-up to #3009

- Add fresh Google-callback identity receipts, generic recovery UI on pricing, and duplicate-purchase guards on both checkout entrypoints. Receipts expire after 24 hours, are rate-limited and consumed once; a pending review does not expire into permission to repurchase. Reauthentication never establishes historical purchase ownership by itself. No public apply endpoint, customer portal, or new support service is introduced.
- Add metadata-only, operator-only inventory/dry-run/apply/reconcile/rollback tooling at `apps/web/scripts/relink-legacy-subscribers.ts`. Durable Upstash journal/reservations and Lua compare-and-set protect every entitlement writer. Incomplete operations deny access, defer subscription webhooks for retry, and remain recoverable after a process crash. Durable misses/outages cannot fall back to stale local entitlement files.
- **Operator SOP:** use a restricted operator host and a private directory outside Git (directory 0700, files 0600). Independently verify the production Vercel project/environment, Stripe account and test/live mode, and Upstash REST resource; encode those exact values and verification reference in the strict `policySchema` from `relink-manifest.ts`. Explicitly approve the historical product/price/currency allowlist; do not infer it from current catalog prices. The CLI checks those values against its explicitly supplied runtime and Stripe account before reading or writing; it never auto-loads sandbox secrets. Target discovery, key enrollment, and live subscriber inventory have **not** been performed by this change.
- **Authority gate:** separately enroll Hayden's Ed25519 public key through the restricted operational approval process and pin it in the protected policy with its enrollment reference. This tooling supplies no default key, signer, `--approved` flag, or self-approval path. Approval is a detached signature over canonical JSON of `{authority:"hayden",digest,scope,expiresAt}` (plus `rollbackHash` for rollback), using `canonical()` and `hashObject()` in `relink-manifest.ts`; `digest` is the exact manifest digest. Key enrollment and policy custody are prerequisites, not an authorization granted by this PR. Never store private signing keys, receipts, evidence, reports, or subscriber data in Git or chat.
- **Read-only review:** run the CLI with `tsx` and explicit `--policy`/`--output`; mode defaults to `inventory`. Inventory has bounded Redis/Stripe pagination and reports incomplete coverage rather than claiming completion. Missing local records, changed emails, shared customers, multiple subscriptions, schedules, missing IDs, unknown products, refunded/disputed/ambiguous payments, and conflicting bindings remain HOLD/REJECT/ESCALATE. For `--mode dry-run --input <case>`, the case follows `recoveryCaseSchema`: legacy email, SHA-256 of the claimant's opaque receipt, and independent purchase-evidence/verifier references tied to the exact immutable account/customer/subscription. Email, checkout links, screenshots, and the receipt alone are not ownership evidence. PASS is eligibility for review, not permission to execute.
- **Apply/reconcile SOP:** extract the returned `manifest` to a private input file and obtain a signature for its exact digest and `apply` scope. Run `--mode apply --input <manifest> --approval <signature> --policy <policy> --output <fresh-report>`. Use a fresh output path each time; reports are never overwritten. Only the approved subscription's identity/version/email/operation/plan metadata can change; commercial terms, customers, sessions, invoices, charges and cancellations are untouched. Exact current invoice product/period, payment, customer, account, mode, metadata and legacy-row snapshots must agree. After a timeout inspect the journal; retries re-read Stripe and reuse the unchanged idempotency key. Use separately signed `reconcile` approval to finish an expired-manifest operation without repeating its provider mutation. Never clear reservations to force progress. Current-state drift remains held for a new explicit review.
- **Rollback checklist:** obtain the report's `rollbackHash` for the exact current purchase/local snapshot and a separate signed `rollback` approval. Rollback stops further applies, acquires the same reservations, restores only metadata fields still owned by that operation, preserves unrelated metadata, and never restores the legacy Pro flag. Later legitimate entitlement changes cause HOLD rather than overwrite. Audit/ownership records remain; there is deliberately no unattended resume switch after a rollback. A new rollout policy/approval is required. Do not edit immutable historical Checkout Sessions or make old checkout links valid.
- **Regression SOP:** run the web billing library/API suites, `auth-billing-identity`, `auth-jwt`, `auth-paths`, `workspace-export-route`, `agents-route`, and `billing-client`, plus web type-check, changed-file ESLint and `git diff --check`. Set `BILLING_RELINK_REDIS_TESTS=1` to include the real-Lua atomicity/crash/race/rollback suite; it launches `redis6-server` on a disposable local Unix socket, never a production URL. Without the flag those Redis tests are explicitly skipped. Use isolated Stripe adapters and scrubbed test credentials. Browser verification distinguishes actual anonymous sign-in handoff from intercepted synthetic pending/held/recovered UI states; it is not a Google OAuth or live Stripe acceptance test.
- Recovered subscriptions re-check the enrolled purchase's current invoice/payment evidence on synchronization. Before rollout, verify that the separately approved Stripe endpoint subscribes to `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `charge.refunded`, `charge.dispute.created`, and `charge.dispute.closed`, in addition to existing Checkout events. No webhook destination configuration is changed by this PR.
- **Release gate:** implementation approval does not authorize deployment, live metadata changes, entitlement migration, authority enrollment, or spend. Before rollout, establish the operator/support path, verify inventory coverage, rehearse rollback, and obtain Hayden's exact release and small-cohort manifest approval. No subscriber is counted recovered until journal, current provider state and local entitlement agree and foreign accounts are denied. Held and incomplete operations must stay visible to operators.
  - **Operational checklist (#3009):** every item below is pending until evidence and sign-off are recorded against the exact release commit in the restricted release record. This documentation update does not attest to production readiness or grant operational authority. Keep personal data, signatures, receipts, snapshots and evidence in restricted storage; publish only sanitized aggregate status and non-sensitive references.
  - [ ] **Assign owners and custody.** Record the named release operator, incident owner, support owner, independent purchase verifier, policy/key custodian and their acknowledged escalation contact/coverage. Hayden remains the release and consequential-operation approver; assigning an operator does not delegate that approval. Unfilled roles or unavailable coverage mean HOLD.
  - [ ] **Verify targets and inventory.** Record independently verified Vercel project/environment, Stripe account/live mode, Upstash REST resource, enrolled public-key reference and protected policy digest. Approve the historical product/price/currency allowlist. Retain timestamped inventory coverage, pagination limits, invalid records and all PASS/HOLD/REJECT/ESCALATE counts; incomplete coverage is not a full inventory. Resolve coverage gaps before rollout approval, and retain unresolved subscriber cases with named follow-up owners rather than declaring them migrated.
  - [ ] **Prepare subscriber support.** Confirm the existing recovery action and staffed support channel are usable before identity enforcement changes. Approve communication explaining required Google reauthentication, independent ownership review and review-pending states—not repurchase. Provide a path for changed-email and held cases without disclosing foreign purchase identifiers. Record support escalation and follow-up expectations; a fresh receipt proves current identity only.
  - [ ] **Rehearse the exact release.** Attach fresh regression evidence for the release revision, including the enabled disposable-Redis atomicity suite, partial failures, uncertain provider responses, concurrent webhooks and guarded rollback. Separately record real Google OAuth and Stripe test-mode acceptance in an isolated environment; intercepted UI states and synthetic adapters are not provider acceptance. Verify the approved production webhook endpoint's event list above, and retain isolated delivery/retry evidence. Production endpoint changes require separate authorization; do not generate live charges, cancellations, refunds or disputes as test probes.
  - [ ] **Approve monitoring and stop thresholds.** Before release, record the monitoring source, baseline, polling cadence, numeric maximum age for incomplete journals, webhook failure/backlog thresholds, accountable observer, and exact cohort observation duration and end time. These values require release approval; this checklist supplies no implicit defaults. Observe access failures, duplicate-purchase attempts, Redis availability, journal stages and provider/local disagreement without logging subscriber data. Missing monitoring or unset thresholds mean HOLD. Any wrong-account access, duplicate subscription created by recovery, unauthorized commercial mutation, target/authority mismatch, or inability to trust durable state stops further applies immediately. An aged incomplete operation, webhook threshold breach or unexplained legitimate-access failure also pauses expansion and triggers incident review.
  - [ ] **Approve release order and cohort.** Record the immutable release commit/deployment artifact, exact initial cohort and manifest digests, approval scopes/expiry, rollout window, support coverage, observation period and safe application rollback target. Obtain Hayden's separate release approval and signed per-manifest apply approvals. Sequence: complete preflight and support readiness; deploy only the approved revision with identity enforcement, recovery UI and duplicate-purchase guards together; verify sign-in/recovery availability and webhook health; then apply only the approved cohort while the operator and incident owner are present. If identity enforcement is already live, record that fact and the subscriber support gap explicitly rather than claiming this sequence already happened. Deployment, inventory PASS or a successful dry run never authorizes a migration.
  - [ ] **Accept each cohort before expansion.** For every recovered case, retain evidence that the journal is reconciled and current Stripe state and local entitlement agree on account/customer/subscription and eligibility. Verify rightful access, foreign-account denial, both duplicate-checkout guards, and cancellation/renewal synchronization using isolated provider-backed lifecycle evidence plus authorized non-mutating cohort checks; do not change a live subscriber's billing lifecycle for validation. Observe the entire approved period with no unresolved stop condition or incomplete cohort operation. Report recovered, held, rejected, escalated and incomplete counts separately. The release owner records acceptance; continue only within the explicitly approved scope, and obtain new exact-manifest approval for additional cases.
  - [ ] **Execute incident handling within authority.** On a stop condition, halt new operator apply invocations, notify the incident owner and Hayden, preserve journals/reservations and capture restricted current-state evidence. Do not disable ownership checks, erase reservations, blindly retry an uncertain mutation, or infer rollback authority from an incident. Reconcile only under its applicable signed scope; obtain a separate rollback signature tied to the exact current `rollbackHash` for subscriber compensation.
  - [ ] **Separate application rollback from compensation.** Before release, identify an independently reviewed application rollback revision that retains immutable-account authorization, duplicate-purchase protection and journal-aware writes. Never roll back to email-based ownership, legacy guest-cookie access or unconditional entitlement writes. If no compatible revision exists, hold and escalate for an approved forward fix instead. An application rollback neither undoes Stripe metadata nor repairs entitlements. Use only the guarded compensation procedure above for subscriber state; never restore an old Pro flag or overwrite later legitimate changes. After rollback, a new rollout policy/approval is required before further applies.
  - [ ] **Close and hand off.** Record the deployed revision, approved scope, observation evidence, final sanitized counts and each unresolved case's restricted follow-up reference/owner. Confirm ongoing webhook monitoring and support coverage. Keep HOLD/REJECT/ESCALATE and incomplete cases visible; do not report full recovery while evidence or reconciliation is missing.

- Close billing-identity impersonation in #3009: require verified Google account claims, bind checkout/subscription metadata and entitlement records to immutable provider account IDs, ignore contact-email ownership and legacy signed guest cookies, and reject unbound or foreign checkout links across activation, renewals, ZIP export, and dataset access. Subscription events update only the matching account/customer/subscription and read current Stripe state; completed-but-unpaid checkout cannot activate Pro. Account IDs authorize access; the existing email storage index is retained, not automatically migrated.
- Billing identity regression SOP (#3009): run the billing library/API suites, `auth-billing-identity`, `auth-jwt`, `auth-paths`, `workspace-export-route`, `agents-route`, and `billing-client`; run web type-check and ESLint on changed sources. Verify anonymous checkout/renew/activate return 401, status stays free, foreign/unbound sessions cannot write or disclose entitlement state, and checkout return preserves its ID through sign-in. Tests must use isolated provider/storage stubs, never live payments or entitlement writes.
- Rollout gate (#3009): existing sessions must sign in again; historical guest cookies, checkout links, and entitlements without account IDs are deliberately untrusted. Before production rollout, separately verify and approve legacy subscriber linking to immutable provider IDs and matching Stripe customer/subscription IDs; never derive a migration from contact email alone and never ask existing subscribers to repurchase. No live entitlement migration, Stripe mutation, deployment, or other DeepSec finding remediation is included in this patch.

- Preserve the sandbox's injected `NODE_EXTRA_CA_CERTS`, `NODE_USE_SYSTEM_CA`, and `SSL_CERT_FILE` in Turbo's uncached development task so grounded chat can validate Gateway TLS certificates. Do not disable TLS verification, hard-code CA paths, or broaden build/test environment access. Related sample: `vp:v0:auJzb1D-fag`. Regression SOP: run `test-env-isolation`, restart the Turbo-launched preview (Node reads certificate settings at startup), confirm the Next process retains these settings, and submit a sample-grounded chat message.

- Let the AI SDK resolve managed Gateway authentication for grounded chat instead of requiring a static API key; bound generation to 25 seconds and return a safe failure on provider errors. Related sample: `vp:v0:auJzb1D-fag`. Load the already-configured Gateway variable from the monorepo root in development only, preserving app-local precedence and blocking unrelated variables. Regression procedure: run `test-env-isolation` and `chat-pack-grounding-route` for scoped environment loading, keyless SDK invocation, provider failure, identity checks, and quota enforcement.

- Fix cached-sample chat returning `pack_not_found`: explicit sample requests use only the server-bundled `vp:v0:auJzb1D-fag` evidence, reject other identities, and retain normal billing/quota checks. No live store fallback or writes. Regression procedure: run `chat-pack-grounding` and `chat-pack-grounding-route`, including wrong-ID, absent-binding, normal-store-miss, and exhausted-quota cases.

- Rebuild Home and Studio as a YouTube-style discovery and creation workspace on `v0/video-to-build-redesign`, using the real feed and bundled Video Pack `vp:v0:auJzb1D-fag`. Add searchable topic filters, transcript/visual evidence, app/agent/workflow drafting, and explicit GitHub/GTM/booking handoffs without claiming live deployment or outreach. Verification procedure: run the discovery, paste, Studio shell, creation-handoff, cancellation, and deployment-gate suites; walk Home → sample → evidence → creation → Launch at 720/1440/1920 widths in both themes. Confirm missing evidence disables drafting and booking remains labeled disconnected.

- Reconcile the preview-auth branch with the canonical Home/Studio shell from #2944 while retaining the carousel, inline sample action, homepage contrast preference, and development auth loader (#1058). Regression procedure: run the HomePasteForm, DailyVideoCarousel, Nav.template, site-shell-collapse, home-sell-surface, auth-paths, and load-development-auth-env tests; verify the sample link stays inside the Home URL bar and retired onramp files remain absent.

- Studio checklist progress renders as a React list under the same `uvai:browser-checklist:v1:` key. The unused Add-pack force-add path and the unused Ship hint are gone. Related: #2328.
- Studio can run a reviewed, video-derived checklist in the browser, with local progress and timestamp links. ZIP download remains separate. See [browser checklist verification](docs/studio-browser-checklist-verification.md); local browser fixture: `vp:v0:auJzb1D-fag`.

- Restore hybrid-D `StudioIdeShell` on `/studio` (VIDEO·AGENTS·TOOLS·FILES·CANVAS·CODE activity rail + Stage). #2944’s source-to-tasks shell regressed the standing studio charter; marketing `/` stays HomePasteForm. Related: #2958.
- Bound the PR iteration loop's workflow-run scan to the last seven days. Related: #2751.
- Video Pack lookups now report noncanonical durable source identities as conflicts; pack POSTs return 409 without metering or replacing the stored row. Related: #2379.
- Simplify Home and Studio to YouTube URL -> reviewable tasks: one URL entry, source/results layout, Tasks / Transcript tabs, on-demand chat, and progressively disclosed export/build controls. Unify teal/Inter tokens, retain source and gate checks, and stop inferring pipeline stages from elapsed time. Research, source references and verification procedure: [design system](.superdesign/design-system.md#research-rationale--2026-12-04). Screenshot source: bundled Video Pack `auJzb1D-fag` with its existing provenance hash; no live-extraction claim.
- Site shell collapse leftovers are gone: the `liveStudio` and `projectWorkspace` flags, the unused `Video.taskEdits` field, and the orphan live-studio helpers and home CSS. `customBadge` stays. Related: #2328.
- Studio Act review-action leftovers are gone: Tasks & Tools review cards, `studioActionCard`, and the `actionsFromStudioRun` `workflowActions` input. Pack `action_items` still render as Next actions. Related: #2328.
- Studio dead-code triage (Cut 6): **delete** PackWorkbench / Act UI leftovers / orphaned GitHub PR opener client. Architecture, artifacts, and stack stay on Cut 4 IA (Code & Spec / Tasks & Tools). Do not restore as a parallel first-class shell. Fixture `auJzb1D-fag`. Related: #2880.
- Studio deploy preflight no longer polls a run id. `POST /api/workflows/studio-deploy` returns a gate or an error, so the unreachable poll, the always-null receipt URL, and the unused live-claim helper are gone. The receipt card remains the only live-URL check. Related: #2328.
- Studio Deploy unify (Cut 5): one G.A.T.E. preflight path + receipt card as primary outcome UI. PASS may show a verified https live URL; non-PASS never claims live. No deploy/billing/credentials policy change; fixture `auJzb1D-fag`. Related: #2872.
- `/api/projects` lists the signed-in owner's projects. Unused visibility and text query filters are gone; the library still filters tabs and search on the client. Studio and projects share one private response helper. Related: #2328.
- Studio IA rename keeps one activity type and one output-section union. The duplicate context-surface mapper, the test-only mode list, and the unused `initialSection` prop are gone. Related: #2328.
- Studio IA rename (Cut 4): Agents/Tools/Files/Canvas/Code activity modes wire to existing chat + four deliverable tabs (Tasks & Tools / Transcript / Preview / Code & Spec). No persona grid; fixture `auJzb1D-fag`. Related: #2868.
- Studio chat artifact stream uses the transcript stage the shell already computed. The unused `activeStage` prop, the orphaned `.studio-chat-timeline` rule, and the second stage derivation are gone. Related: #2328.
- Studio Agents chat shows Cut 3 pack-forming artifact stream (skeletal → real extract stages → settled architecture/artifacts/stack preview). No mock pack content; fixture `auJzb1D-fag`. Related: #2862.
- Studio event display reads pack `events[]` through one parser. The unused display count, sample-events wrapper, and lib task note are gone. Related: #2328.
- Studio stage shell keeps one activity mode and derives the mobile pane from it. The second pane state, unused controlled props, and the `[hidden]` `!important` overrides are gone. Related: #2328.

### 2026-12-10: Preview authentication configuration

Related: [Google sign-in hardening #1058](https://github.com/groupthinking/EventRelay/issues/1058).

#### Fixed

- Load an explicit authentication-only allowlist from the monorepo root `.env.development.local` before Next configures `apps/web`. App-local and injected values retain precedence; production, tests, unrelated service credentials, and auth-bypass flags are excluded.
- Provision the approved existing Google OAuth client in Development and Preview without changing Production or either environment's session secret. Credential values remain outside Git.
- Cover HTTPS preview session verification and rejection of a cookie signed with a different environment secret.

#### Regression SOP

- Confirm Google client ID/secret and an environment-specific `NEXTAUTH_SECRET` are configured in the intended Vercel environment; never copy the production session secret or enable an authentication bypass.
- Set the sandbox's ignored `apps/web/.env.development.local` `NEXTAUTH_URL` to its exact HTTPS preview origin, not production or localhost. For a deployed preview, use the deployed origin or NextAuth's `VERCEL_URL` inference. Keep ephemeral sandbox URLs out of shared project settings and Git.
- In the Google OAuth client's authorized redirect URIs, register the exact preview origin plus `/api/auth/callback/google`. Google does not accept wildcard callback URLs. A `redirect_uri_mismatch` requires this provider-side change; do not treat a successful Google handoff as completed authentication.
- Run the six auth suites (`test-env-isolation`, `auth-config-source`, `auth-jwt`, `auth-paths`, `proxy-auth-gate`, and `e2e-preview-auth`) with Vitest, plus the web app type check and ESLint on changed tests.
- Verify `/api/auth/providers` advertises that callback, unauthenticated and invalid-session requests to `/api/agents/dispatch` return 401, and `/api/auth/session` remains reachable without disclosing a user. Record login through Google and back to the preview with a real authorized user; the final OAuth round trip remains unverified until Google accepts the callback.

### 2026-11-24: Long Video Packs use one agentic Gemini call

Tracked by #2808.

#### Changed

- A YouTube video of at least 300 seconds is extracted with one direct Gemini Interactions call on `gemini-3.8-flash`, `processing: "agentic"`, and `thinking_level: "high"`. The call sends no offsets and no fps. Shorter clips keep the static shard path.
- A grounded citation on that call must stay inside `0..durationSeconds`. A citation past the duration is invalid (`out-of-range-citation`).
- An empty response, invalid JSON, or an SDK rejection of agentic processing throws `VideoPackExtractError`. There is no static full-video fallback.

### 2026-11-22: Obsolete unused-surface cleanup

#### Removed

- Fly deploy script and `FLY_API_TOKEN` setup/template refs
- Broken `scripts/nightly_audit_agent.py` and its unit test
- Empty `STAGE_RUNNERS` autonomous-video CI scripts, workflow, and unit tests
- Unused `infrastructure/k8s/ray/**` manifests (kept `src/uvai/ml` library)
- Deleted-backend verify/populate/load probes and `AUTOMATION_LAUNCHER.sh`

#### Changed

- Relocated `knowledge_base` to `src/agents/knowledge_base.py` and fixed the
  `mcp_agent_network` import (no more `scripts/` on `sys.path`)
- Retargeted `tests/e2e/pipeline.test.ts` so `/features` and `/dashboard`
  assert permanent redirects to `/` and `/studio`

### 2026-11-22: Honest Studio Events and Pro export toast (apps/web)

Tracked by #2491. Live unsigned dogfood of `pBsT6v-ciO8` on uvai.io.

#### Fixed

- Detected events no longer render analysis `insight` cards when the Video Pack has no `events[]`. Empty copy is "this pack has no extracted events".
- `verifyIdentityPack` keeps real pack `events[]` so Detected events can render extracted events when the store actually has them. It still does not invent events from visual_elements or analysis insights.
- Live Events stage counts pack `events[]` only. Visual on-screen elements stay under Keyframes extras, not as extracted events.
- Unsigned **Export** / Ship this on 402 stays on Studio with a Pro-required toast. It does not assign `window.location` to Stripe Checkout.

### 2026-11-22: Studio transcript, player, export, and proposed-tool honesty (apps/web)

Related: #2491. Does not close it. Dogfood video `pBsT6v-ciO8`. No G.A.T.E. No invented events.

#### Changed

- A slow transcript fetch shows the remaining-time estimate in the transcript pane. A failed fetch keeps **Retry transcript** next to the error in the live Studio transcript.
- A YouTube player that does not load is covered by an error state with **Retry player** and **Open on YouTube**.
- The Video Pack ZIP success toast sits above the sticky mobile dock and uses the page colors so the download confirmation stays visible.
- Named pack tools, including SeaDance 2.5, Claude Fable 5, Character.ai, and Cluely Desktop, render as **Proposed** cards that say UVAI has not run them.
- Studio content on a narrow screen keeps 72px of clearance above the sticky pane dock.

### 2026-11-19: WebMCP preview permissions ([#2746](https://github.com/groupthinking/EventRelay/pull/2746))

#### Fixed

- Skip optional WebMCP tool registration when the browser's permissions policy
  denies `tools`, and handle permission failures without unhandled rejections.
- Handle in-flight registration cancellation during Studio effect cleanup while
  preserving diagnostics for unexpected failures. Security headers are unchanged.

#### Regression SOP

- Run `npm --workspace=apps/web run test -- src/lib/__tests__/webmcp-studio-tools.test.ts`
  for changes to WebMCP initialization (16 tests cover registration, denied or
  unavailable APIs, audits, and cancellation).
- Run the web app type check and ESLint on the changed TypeScript files.
- Check `/studio` normally and with `Permissions-Policy: tools=()` enforced by a
  local verification proxy. Confirm the sidebar toggles after hydration and no
  uncaught errors appear. Preserve restrictions rather than enabling tools in
  embedded previews; forward development WebSocket traffic through the proxy.

### 2026-11-22: Grok Vercel MCP uses OAuth, not VERCEL_TOKEN (docs)

#### Changed

- `.grok/config.toml`: Vercel MCP stub is URL-only (`https://mcp.vercel.com`).
  A static `Authorization: Bearer ${VERCEL_TOKEN}` header made Grok skip OAuth
  and fail `mcp doctor vercel` with `invalid_token`. GitHub still uses
  `Bearer ${GITHUB_TOKEN}`. First Vercel grant is stored in
  `~/.grok/mcp_credentials.json`. (#2778)
- `docs/vercel-ai-setup.md`: Vercel MCP is Streamable HTTP + OAuth 2.1;
  `VERCEL_TOKEN` remains CLI/REST-only.

### 2026-11-22: Evidence-bound local video reconstruction

#### Added

- A local UVAI Video Pack → browser reconstruction → EventRelay command path, tracked by [#2798](https://github.com/groupthinking/EventRelay/issues/2798). The strict contract separates source-linked evidence, inferred architecture, generated files and verified browser behavior, with a reusable JSON Schema projection.
- An original browser interface for the retained `auJzb1D-fag` tutorial's URL attachment, structured-summary rendering and image-annotation flows. Imported outputs are explicitly user-supplied; live inference and token counts are not simulated as successful model calls.
- Fixed-argument integration with the existing durable local artifact harness. Receipts bind immutable manifest content, exact source/profile/generated bytes, the browser run and capture inventory. Missing, failed or changed evidence cannot replay as verified.
- Focused contract/CLI regressions and a Chromium CI workflow retaining screenshots, recordings and source-bound receipts. The [reconstruction SOP](docs/video-reconstruction.md) records source provenance and the duplicate-poster/timestamp discrepancy.

Full original-app acceptance, live inference, visual parity and deployment remain held. The public Studio, existing evidence-viewer export, extraction provider, pack store and Origin G.A.T.E. are unchanged.

### 2026-11-22: Remove finished lib task logs

#### Removed

- Ten completed `PLAN.md` files under `apps/web/src/lib/`. Nothing in the app imported them. Emitter fixtures and tests stay. (#2793)

### 2026-11-22: Remove fixture-only skill import and factory handoff (apps/web)

Tracked by #2786.

#### Removed

- `chatgpt-mcp-skill-import` and `factory-video-pack-handoff`, plus their tests. Neither module had a production importer. The `xymcbrfsj4c-emit` fixture stays; other pack tests still use it.
- Direct `yaml` dependency. It was only imported by the skill-import module. Vite still lists `yaml` as an optional peer.

### 2026-11-22: Remove pack-build-live re-export barrel (apps/web)

Tracked by #2788.

#### Removed

- `pack-build-live.ts`. It only re-exported `pack-build-live-client`, and the Studio UI already imports the client. The pack-build-live tests now import the client directly.

### 2026-11-22: Drop unused studio store search surface

#### Removed

- Studio video store no longer keeps `searchQuery`, `searchResults`, `searchLoading`, `setSearchQuery`, `loading`, `setLoading`, or `selectedVideo()`. Nothing in the studio reads them. `processVideo` and the persisted video list are unchanged.
- Unused `SearchResult`, `Activity`, and `PipelineResult` types. `pipelineResult` was never written.

### 2026-11-22: Remove unused transcript embedding path (apps/web)

Tracked by #2787.

#### Removed

- `embedding-store.ts` and `gemini-embedding.ts`. Neither had a production importer after `/api/video/search` was removed. Both were unchanged since the November 4 lib audit.
- Gateway embedding helpers that only those modules called: `gatewayEmbed`, `gatewayEmbedOne`, `chunkTextForEmbedding`, and `VERCEL_AI_GATEWAY_EMBEDDING_MODEL`. Chat completion on the same client stays.

### 2026-11-22: Remove unused lib helpers (apps/web)

Tracked by #2790.

#### Removed

- `hasUpstashSearch`, `packChapterSchema`, `JSON_CANVAS_SPEC`, `JSON_CANVAS_SPEC_URL`, and deprecated `resolveBillingEmailFromRequest`. Each had no caller. The files were unchanged since the November 4 lib audit.
- Unused `zipUtf8Files` import in `action-surface.ts`. The export stays; workspace export and its tests still call it.

### 2026-11-22: Anonymous Studio Ship this skips named-tool checks (apps/web)

Dogfood pack `pBsT6v-ciO8` (SeaDance 2.5, Claude Fable 5, Character.ai, Cluely Desktop).

#### Changed

- Named-tool stack checks that UVAI cannot run stay `unknown`. Their label says they can be skipped and are not a production hold. It does not mark them passed.
- The sticky Studio action is **Ship this** (`studio-ide-ship`). It enables from pack exportability (transcript, architecture, artifacts, or stack) and is not disabled by those four checks.
- Signed-in `deployHoldReason` still holds while Vercel, Shopify, or GitHub checks in `pack.stack.tools` are open. Anonymous Studio does not start a G.A.T.E. deploy.

### 2026-11-20: Grok Build project MCP wiring (docs)

#### Added

- `.grok/config.toml`: project-scoped GitHub and Vercel MCP stubs. GitHub uses
  the official remote `https://api.githubcopilot.com/mcp/` with
  `Authorization: Bearer ${GITHUB_TOKEN}`. Vercel uses `https://mcp.vercel.com`
  with `${VERCEL_TOKEN}` (optional `${VERCEL_TEAM_ID}`). Stubs are committed;
  `grok mcp add ... -s project` comments use single-quoted headers so a
  shell-exported token cannot land in the tracked file. (#2760)

#### Changed

- `AGENTS.md`: remaining locked public facts (repo of record, extractor model
  id, pack store resource name, no-bounce list, 50/50 exit). README points
  `grok inspect --cwd` at those instructions. (#2760)

### 2026-11-19: Nightly audit cleanup (apps/web)

Tracked by #2756.

#### Removed

- Unwired HTTP surfaces with no in-repo caller: legacy `/api/video`, dashboard embed, search, video search, video generate, extract-events, agent dispatch/status, realtime session, training, refinery dataset, studio chat routes, and `/api/v1/video/*` aliases. `/api/agents/actions` stays; the durable review journal imports it.
- Shared in-memory preferences route (`let sessionPreferences`) and its unused client.
- Studio deploy durable workflow. `POST /api/workflows/studio-deploy` stays a 409 G.A.T.E. refusal and does not start a run.
- Unused `agentWorkflowUi` flag, discarded Studio computations, GitHub PR server action with no button, unused field/empty/label/separator primitives, styled-jsx types, and two unreferenced public PNGs.

#### Changed

- Public privacy, terms, API docs, and `GET /api` name the product UVAI.
- Renew panel, spec-review button, and alert use the light studio tokens.
- Studio chat `POST /api/chat` uses `AbortSignal.timeout(30_000)`.
- `test:gate` no longer lists the deleted `OneLoopStudio.gate.test.tsx`.
- Pricing no longer carries the hidden billing-marker paragraphs. Checkout still names Turnstile in visible copy.
- Pack admission fixtures no longer use the banned video id.
- The home smoke spec matches the current heading.

`apps/hybrid-workspace` is unchanged. Auth-path entries for the removed URLs stay, so those paths remain session-gated. `apps/backend/requirements.txt` pins the pydantic 2.14.3 and pydantic-core 2.50.4 versions already resolved for that file on main.

### 2026-11-13: Agent staff governance (docs)

#### Added

- `docs/agent-staff-governance.md`: five rules, a single human approval gate
  (production deploys, live DB, billing/spend, credentials/access), a standing
  CI-green merge policy (POL-001), the inconsistency-to-policy loop, and the
  agent hiring brief.
- Summary section in `AGENTS.md`, `CLAUDE.md` and `GEMINI.md` pointing to it.

### 2026-05-22 — UVAI Phase 1: SEO, a11y, static assets

Baseline pulse identified the following gaps between repo `main` and the live
`uvai.io` deployment (live was stale; assets referenced by `layout.tsx` 404'd):

#### Added

- `apps/web/public/` directory with previously-missing static assets referenced
  by `apps/web/src/app/layout.tsx`:
  - `favicon.ico` (multi-resolution: 16/32/48/64)
  - `icon.svg` (vector, gradient-on-void brand mark)
  - `apple-touch-icon.png` (180x180)
  - `og-image.png` (1200x630 OG/Twitter card)
  - `manifest.json` (PWA manifest with theme colors)
  - `robots.txt` (allow all, sitemap pointer)
- `apps/web/src/app/sitemap.ts` — Next.js Metadata Route sitemap generator
  for `/`, `/dashboard`, `/pricing`, `/features`, `/playground`.
- JSON-LD structured data (`Organization`, `WebSite`, `SoftwareApplication`)
  injected via `apps/web/src/app/layout.tsx`.
- Skip-to-main-content link in `layout.tsx` for keyboard / screen-reader users.

### Changed

- `apps/web/src/app/layout.tsx`: `metadataBase` and `openGraph.url` corrected
  from `https://v0-uvai.vercel.app` to canonical `https://uvai.io`. Added
  `alternates.canonical`.
- `apps/web/src/app/page.tsx`: `<main>` now has `id="main"` to receive the
  skip link target.
- `apps/web/src/components/landing/LandingNav.tsx`: added `aria-label="Primary"`
  on `<nav>`, `aria-label` on the GitHub external link with "(opens in new tab)"
  hint, `aria-label="UVAI home"` on the brand link, and visible focus rings on
  all interactive elements.
- `apps/web/src/components/landing/HeroSection.tsx`: visible focus rings on
  primary and secondary CTAs; `prefers-reduced-motion` honored for the marquee
  animation.

### Notes / known follow-ups (not in this change)

- ~~`apps/web/next.config.js` contains duplicate `redirects()` / `headers()`
  function declarations~~ — resolved since: the file now contains exactly one
  `redirects()` and one `headers()` declaration.
- Live `uvai.io` title `UVAI — Video to Software` is stale vs `main`
  (`UVAI — The Action Layer for Video`). Resolving requires redeploy and is
  out of scope for this PR (no production / Vercel access used).

### 2026-05-22 — Review fixes for PR #202

#### Changed

- `apps/web/src/app/layout.tsx`: replaced `dangerouslySetInnerHTML` JSON-LD
  injection with React `<script>{jsonLdString}</script>` children, escaping
  `<` as `<` to prevent any nested `</script>` breakout. Complies with
  the repo's no-`dangerouslySetInnerHTML` policy.
- `apps/web/src/app/layout.tsx`: moved `id="main"` onto the root layout's
  content wrapper so the skip-to-main link works on every route, not only
  the homepage.
- `apps/web/src/app/page.tsx`: removed the now-duplicate `id="main"` from
  the homepage `<main>` element.
- `apps/web/src/lib/site.ts` (new): single `SITE_URL` constant. Adopted by
  `layout.tsx` and `sitemap.ts` so canonical URL changes happen in one place.

#### Fixed

- `CHANGELOG.md`: markdownlint MD022 — added blank lines after `#### Added`,
  `### Changed`, and `### Notes / known follow-ups (not in this change)`
  headings.
