# Video workspace preview and source checks

This preview uses the existing Studio handlers for analysis, playback, task review, export and preflight. The layout keeps the player and both work panels mounted when switching between Split and Focus. A gated action still requires its original evidence and authority.

## Run the interface

Use the Node version supported in the root manifest. Install with npm at the repository root, then start the app with the public flag.

```sh
npm ci
NEXT_PUBLIC_VIDEO_WORKSPACE=1 npm run dev:web
```

On Vercel the root build command sets that public flag only for preview builds of `feat/restore-video-workspace-ui`. Production and other branches use the existing UI. Turbo tracks this public Next.js variable in the cache key. No provider secret is added to the build environment.

1. Try a sample on Discover, then select a chapter. Switch between Split and Focus and verify the same player and selected source remain mounted.
2. Check Tasks, Transcript, Agent, Preview and Code. Check the downloaded notes against the selected video. A missing hosted spec must remain visibly unavailable.
3. Search by channel and filter by topic. Confirm that playing a card only loads its player. Analyze in Studio is a separate explicit action that can start billable work.
4. Repeat on a phone, half-screen and desktop with both themes. Verify navigation, account controls, source limitations and the existing preflight gate. Check the original interface with the flag off.
5. Run the web suite, then run the saved-video browser check against an isolated loopback dev server.

```sh
npm test -w eventrelay-web
STUDIO_URL=http://127.0.0.1:3000/studio node apps/web/scripts/studio-browser-checklist-smoke.mjs
python3 -m unittest scripts.testing.test_video_workspace_watch
node --test apps/web/scripts/video-workspace-input.test.mjs
```

## Run a local source check

Use a trusted, clean checkout, Python 3.11+, the repository's Node dependencies, Playwright Chromium, yt-dlp and existing read access through gh, vercel and gcloud. Set `RECONSTRUCTION_CHROMIUM` to an installed Chromium executable if the Playwright browser is unavailable. The monitor uses CLI sessions and removes stale token overrides. Keep reports outside the repository.

```sh
python3 scripts/testing/video_workspace_watch.py "$HOME/Library/Application Support/UVAI/Video proof" --revision "$(git rev-parse HEAD)"
```

The check reads GitHub main, the deployment behind uvai.io, the Cloudflare API health response, and Cloud Run readiness and traffic. It checks the newest Videos entry on each official channel. For a new source, it requests metadata and English subtitles without downloading the video. It builds the existing App Builder template in a temporary directory. The source text is data. The process does not run commands from a video, use the paid extraction endpoint or deploy the output.

Each video directory holds a portable HTML review workspace and a separate browser receipt. The receipt distinguishes caption intervals, published chapters and missing captions. Browser checks cover source identity, timestamp URL changes and local checklist persistence across reloads. The browser blocks external requests during verification, so playback is unverified. These are chapter reviews. A generated review prompt cannot establish that the video demonstrated that task, that an external action ran, or that the app shown in a video was recreated.

Read `latest.json` for the current run and `history.jsonl` for earlier runs. A return code of 1 means at least one check needs attention. Compare each artifact's verification time with the current observation time. The monitor verifies the existing HTML digest when an upload repeats. To retry a chapter-only result while keeping evidence, use a fresh report directory. If a scheduled checkout moves or becomes dirty, review the changes before updating its pinned revision. A healthy origin can still serve an old revision after a failed rollout. Inspect Cloud Run before changing production traffic.
