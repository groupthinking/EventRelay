# Studio browser checklist acceptance

Intent: run one reviewed, video-derived checklist directly inside Studio. ZIP export is optional; the existing checkout and deploy gates are unchanged. The first slice does not execute generated code, deploy to another host, or claim to recreate the app shown in a video.

1. Use a saved result for a known video. Select its checklist plan, then Run in browser.
2. Check a step. Reload and reopen the plan; the same step stays checked.
3. Choose a timestamp. Verify the source player receives that exact timestamp for the same video.
4. Open another source; previous progress must not transfer.
5. On Vercel preview, repeat with the saved DevDay result, check real playback, and record the preview URL, commit, time and outcome. After an authorized release, repeat on production with a fresh real link before saying video-to-app works.
6. Keep the checklist link, ZIP and live-build claims separate. A page load or green CI is not acceptance. Do not buy credits or run an unnecessary duplicate for steps 1–4.

Before publishing a change, run the entire web lint, TypeScript, and web test checks; focused interaction tests alone do not check React Compiler lint.
Local repeatable verification: start Studio on loopback and run `STUDIO_URL=http://127.0.0.1:3789/studio CHROMIUM=/path/to/chromium node apps/web/scripts/studio-browser-checklist-smoke.mjs`. It blocks external networking and verifies the YouTube iframe handoff, not real YouTube playback.
