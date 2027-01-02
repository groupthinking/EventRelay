# Studio caption import and layout smoke

This opt-in, browser-local import is separate from provider extraction and the saved Video Pack cache. With `NEXT_PUBLIC_VIDEO_WORKSPACE=1` and `NEXT_PUBLIC_STUDIO_CAPTION_IMPORT=1`, open Studio, choose **Import timestamped captions**, and paste an authorized transcript as `MM:SS line` or alternating timestamp/text lines. Supply the video’s URL and a short use-case interview. The planner returns a draft and source links. No captions are uploaded; the panel does not save, deploy, or prove that the pasted text belongs to the supplied URL. The caption digest and source identity are separate.

A negative import clears the previous result. The parser rejects empty cues, duplicate/descending timestamps, unsupported source URLs, and over-limit input. It does not invent missing speech, visual steps, or end timestamps: the interval boundaries are display bounds inferred from adjacent starts.

- `npm --workspace apps/web test -- src/lib/__tests__/studio-caption-import.test.ts`
- With local Studio running and Chromium installed: use `STUDIO_CAPTIONS_FILE=/path/to/authorized-captions.txt STUDIO_EXPECTED_CUES=79 node apps/web/scripts/studio-caption-import-smoke.mjs` for the GitHub Actions tutorial at `BQrohJ3PT7I` (set `STUDIO_TEST_URL` only to change the loopback port).
- `node apps/web/scripts/video-workspace-release-smoke.mjs` uses the cached Studio sample and checks Discover, Focus, Split and stable source identity at desktop and mobile widths. In CI it runs against a local build configuration with the workspace flag on. This is not production deploy verification.

Release approval and native URL-to-transcript ingestion are separate from this pilot.
