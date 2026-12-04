# UVAI evidence-first design system

## Product character

UVAI is a serious video-intelligence workbench, not a generic AI chat surface. It should feel precise, calm, technical, and auditable. Preserve the recognizable black/teal visual language from production while replacing decorative confidence with visible evidence states.

## Color roles

- Canvas: `surface-950` / `#020617`; elevated surfaces use `surface-900` / `#0f172a` with low-opacity white borders.
- Primary action: teal `#14b8a6`; hover/focus may move toward `#2dd4bf`.
- Evidence/source: cyan `#22d3ee`.
- Verified/healthy: green `#22c55e`.
- Needs review/degraded: amber `#facc15`.
- Failed/blocked: red `#ef4444`.
- Text: white for primary, `#bdc8d8` for secondary, `#93a4b8` for tertiary. Never use low-opacity text for critical state.
- Light mode uses teal `#0f766e` with white button text. Dark mode uses dark `#042f2e` button text on teal. High-contrast overrides preserve the same color roles.

## Typography

- Headings, body and controls: Inter, backed by system sans. One type family for the product; no editorial serif or additional display font.
- Transcript timestamps, run IDs, sources, checksums, and agent traces: JetBrains Mono.
- Use compact uppercase labels only for metadata; do not uppercase prose.
- Fonts are self-hosted in `apps/web/src/app/fonts/` from the official `rsms/inter` and `JetBrains/JetBrainsMono` distributions, with adjacent SIL Open Font Licenses. Builds and rendering do not depend on access to Google Fonts.

## Geometry and density

- App shell radius: 12–16px. Compact evidence rows: 8–10px. Pill radius is reserved for short statuses and filters.
- Desktop workspace has two regions: source video on the left, Tasks / Transcript on the right. No activity rail or always-open chat column.
- At half-screen widths the source stacks above the results. Mobile has explicit Video / Results controls; result tabs support arrow keys, Home and End. Do not rely on global descendant selectors to rearrange layout.
- Default control target is at least 44px on touch surfaces.

## Core component states

### EvidenceStatus

Required values: `verified`, `processing`, `degraded`, `failed`, `unavailable`. Pair icon, label, and concise explanation; color alone is insufficient.

### ProvenanceRow

Show source URL/domain, acquisition method, fetched-at timestamp, segment count, duration coverage, and a link/command to inspect raw evidence. Unknown values render as `Unavailable`, never as an invented zero.

### PipelineStage

Show factual run state, elapsed time, and error/retry information. A stage may be `complete` only when its declared output contract validates. Never animate fake progress.

The Studio receipt list says `Received`, `Waiting` or `Unavailable` based on actual fields. Elapsed time and percentage never advance a stage. The bundled sample is explicitly a cached replay, not live extraction.

### TranscriptSegment

Show verified source timestamp, text, and confidence/source metadata when available. Seeking requires a playable source and a valid timestamp; otherwise the control is disabled with an explanation.

## Interaction principles

1. A complete state means the input was acquired, transformed, validated, and persisted.
2. Keep errors in context with recovery actions and preserve partial evidence.
3. Destructive actions require confirmation; retries use the same generation/run identity unless the user explicitly starts a new run.
4. Every icon-only control has an accessible name and visible focus state.
5. Motion is limited to state transitions and respects `prefers-reduced-motion`.

## Anti-patterns

- No fabricated agent timelines, hard-coded confidence scores, or universal quality passes.
- No blank cards or blank protocol rows.
- No marketing claims such as “all systems operational” unless backed by current health checks.
- No generic gradient-heavy AI dashboard motifs that obscure hierarchy.
- No local-only result records presented as durable platform history.

## Existing implementation anchors

- Tokens: `apps/web/src/app/globals.css`, `apps/web/tailwind.config.js`.
- Primitives: `apps/web/src/components/ui/`.
- Shell: `apps/web/src/components/Nav.tsx` and landing navigation/footer.
- Landing: `apps/web/src/app/page.tsx`, `components/home/HomePasteForm.tsx`, `styles/home-simple.css`.
- Workspace: `apps/web/src/components/OneLoopStudio.tsx`, `components/studio/StudioIdeShell.tsx`, `StudioIdeOutput.tsx`, `StudioBoundTasks.tsx`, and `styles/studio-simple.css` (component/style paths relative to `apps/web/src/`).
- Source/context inventory: `.superdesign/init/` is historical; the implementation anchors above supersede its retired workspace references.

## Progressive disclosure

1. Landing: one promise, one YouTube field, Get tasks, and an actual Studio screenshot of the cached sample. Pricing and checkout belong to `/pricing`.
2. Empty Studio: one URL field and Try sample. No result columns, status badges, preflight or export controls before source evidence exists.
3. Running: video, elapsed time, factual evidence receipts and Stop. Keep partial evidence and errors visible.
4. Results: Tasks / Transcript, source details and Export. Source-linked proposals are not verified execution. Missing task citations remain needs-review, not invented timestamps.
5. Chat opens in a native modal drawer, preserving the underlying video and results. Escape / Close restore focus; quotations open the same drawer. Chat is not another URL entry point.
6. Code, checks, hosted preview and build preflight remain available behind explicit Advanced / Build options controls after a pack exists. Existing entitlement and G.A.T.E. checks still apply.

## Research rationale — 2026-12-04

The opportunity is **tutorial to reviewable next steps**, not another generic summary or a claim that timestamps alone are unique.

- [Google's NotebookLM announcement (2024-09-26)](https://blog.google/innovation-and-ai/products/notebooklm-audio-video-sources/) already documents public YouTube inputs, transcript-linked citations and an embedded player. Source inspection is baseline competition.
- [Eightify's official product page](https://eightify.app/nl/) markets quick YouTube summaries and timestamp navigation. Competing only on summarization or time saved is weak differentiation.
- [Scribe's funding announcement (2025-11-12)](https://scribe.com/library/scribe-raises-series-c) reports over 5 million users and 10 million documented workflows. [TechCrunch (2025-11-10)](https://techcrunch.com/2025/11/10/scribe-hits-1-3b-valuation-as-it-moves-to-show-where-ai-will-actually-pay-off/) reports 78,000 paying organizations, based on company figures. This supports demand for actionable workflow documentation, not independently audited demand for UVAI or YouTube-to-code.
- [Tango's plan update (2026-12-02)](https://www.tango.ai/blog/more-tango-on-every-plan) describes guided workflows and transcription. It is an adjacent alternative for documenting a process while performing it, rather than starting with someone else's tutorial.

Initial target hypothesis: builders and operations teams turning tutorials into repeatable work. UVAI should foreground proposed tasks, their source limitations and export, then reveal execution tooling only when useful. Preserve existing pricing; no competitor pricing or new SKU is inferred here.

Demand for this exact product and willingness to pay remain unproven. Validate with observed URL-to-first-useful-task completion, citation inspection, successful export, repeat use and paid conversion; do not substitute funding, broad AI adoption or vendor user counts for product-market fit. No numeric success probability is supported by this research.

The supplied Notion brief could not be retrieved from this environment (DNS failure on both `app.notion.com` and `www.notion.so`); its contents were not used or inferred.

### Visual verification procedure

Use the bundled sample, visibly labelled as cached, to exercise empty, replaying, complete and failed/partial states without paid model calls. Check Tasks / Transcript, source seeking, drawer focus/Escape, existing export and preflight gating. Record a continuous full-page, multi-route walkthrough of `/`, `/studio`, `/pricing`, `/docs/api` at 720x900, 1440x900 and 1920x1080 in dark/light modes, plus mobile and high contrast. Capture `public/studio-preview.webp` from the actual rendered sample, not a fabricated dashboard. Keep recordings in session artifacts rather than the application bundle.
