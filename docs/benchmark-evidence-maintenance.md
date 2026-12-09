# Benchmark evidence maintenance

Static examples in `apps/web/src/lib/verified-benchmarks.ts` are fixtures, not provider receipts. Their hashes verify only the integrity of the checked-in text. Titles, timestamps and source URLs do not verify that text against a video.

When editing these examples, preserve `static-fixture` acquisition/source, `transcriptVerified: false`, an empty acquisition timestamp, null measured latency and a nonpassing, unavailable quality assessment. Never substitute a fixture for a failed live extraction.

Run `npm test --workspace apps/web -- src/lib/__tests__/verified-benchmarks.test.ts src/lib/__tests__/analysis-evidence.test.ts src/lib/__tests__/linked-sop.test.ts` before submitting a change. The regression test must reject fixture acceptance while retaining hash integrity and scaffold generation.

Record real provider acceptance separately with the source URL, immutable code revision, acquisition receipt, observed timestamps, attempts and outcomes. A successful fixture test is not live acceptance. This correction does not resolve the durable workflow acceptance gate tracked in https://github.com/groupthinking/EventRelay/pull/2472.

## Capped direct-video benchmarks

Set a positive `maxModelDispatches` on the extraction harness. With the built-in direct-video adapter, each consumed dispatch allows at most one HTTP request: SDK retry, automatic continuation, and redirect following are disabled. The cap is shared across shards and higher-level retries. Partial output that needs continuation is not accepted. Capped extraction uses deterministic planning and merging, skips the default caption fetch and transcript model, and can backfill explicitly injected caption fixtures without using a model. Default, uncapped Studio extraction is unchanged. Custom injected clients are trusted test boundaries; the built-in transport cap cannot govern their own side effects.

The normal web Vitest job in `.github/workflows/ci.yml` discovers `google-genai-video-transport.test.ts` and `video-pack-extractor.test.ts`. For local verification, run:

```sh
npm --workspace=apps/web test -- src/lib/__tests__/google-genai-video-transport.test.ts src/lib/__tests__/video-pack-extractor.test.ts
```

The transport test counts HTTP POSTs at a loopback listener using the installed SDK, a dummy key, and synthetic responses. Invalid input must send zero requests; success, permanent and transient errors, redirects, and continuation-required responses must send one. Record the commit, exact SDK and command, test counts and timestamp. This is not a dollar ceiling, a test of other providers or routes, or a receipt for live extraction.

### One private Studio preview

Use the dedicated `chirp/uvai-preview-one-video` branch (a Vercel Preview) and its isolated Upstash integration. Set `UVAI_PREVIEW_SINGLE_VIDEO_ID` only for that preview branch. Its server runtime must receive `UVAI_PREVIEW_KV_REST_API_URL` and `UVAI_PREVIEW_KV_REST_API_TOKEN`; do not reveal their values. There is no fallback to the regular Redis credentials on this branch, including before the video is selected. Production keeps its existing storage and admission behavior. The first valid workflow attempt consumes the durable slot before model I/O; a replay or another Studio POST must not open the slot again. Verify separate storage, one authorized funded provider, and a fresh source before running. Local tests do not authorize a paid extraction or attest that one succeeded.
