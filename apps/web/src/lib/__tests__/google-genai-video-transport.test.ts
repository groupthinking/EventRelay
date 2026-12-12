import { createServer } from 'node:http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runShardVideoInteraction, type ShardVideoCall } from '../google-genai-video';

const call: ShardVideoCall = {
  sourceUrl: 'https://www.youtube.com/watch?v=auJzb1D-fag',
  start_s: 0,
  end_s: 30,
  model: 'gemini-3.8-flash',
  systemInstruction: 'Offline fixture.',
  sectionPrompt: 'Report evidence.',
};

describe('direct video HTTP request cap (real SDK, loopback only)', () => {
  let server: ReturnType<typeof createServer> | undefined;
  let statuses: Array<number | 'continuation'>;
  let requests: string[];

  beforeEach(async () => {
    statuses = [];
    requests = [];
    const fetchLoopback = globalThis.fetch.bind(globalThis);
    const listener = createServer((req, res) => {
      requests.push(req.method ?? '');
      req.resume();
      const fixture = statuses.shift() ?? 418;
      const status = fixture === 'continuation' ? 200 : fixture;
      res.writeHead(status, status === 307
        ? { location: '/v1/interactions', 'content-type': 'application/json' }
        : { 'content-type': 'application/json' });
      res.end(JSON.stringify(status === 200
        ? fixture === 'continuation'
          ? { id: 'offline-partial', status: 'requires_continuation', continuation_token: 'offline-token', output_text: 'Partial evidence.' }
          : { id: 'offline-interaction', status: 'completed', output_text: 'Offline evidence.' }
        : { error: { code: status, message: 'Offline fixture error' } }));
    });
    server = listener;
    await new Promise<void>((resolve, reject) => {
      listener.once('error', reject);
      listener.listen(0, '127.0.0.1', resolve);
    });
    const address = listener.address();
    if (!address || typeof address === 'string') throw new Error('Missing local listener');
    const origin = `http://127.0.0.1:${address.port}`;
    vi.stubEnv('GEMINI_API_KEY', 'offline-transport-fixture');
    vi.stubEnv('GOOGLE_API_KEY', '');
    vi.stubEnv('GOOGLE_GENAI_USE_VERTEXAI', 'false');
    vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (url.hostname !== 'generativelanguage.googleapis.com' ||
          !url.pathname.endsWith('/interactions') ||
          (init?.method ?? (input instanceof Request ? input.method : 'GET')) !== 'POST') {
        throw new Error('Unexpected SDK request; external network forbidden');
      }
      return fetchLoopback(origin + url.pathname, {
        method: 'POST',
        signal: AbortSignal.timeout(2_000),
        redirect: init?.redirect ?? (input instanceof Request ? input.redirect : undefined),
      });
    });
  });

  afterEach(async () => {
    const listener = server;
    server = undefined;
    if (listener) {
      listener.closeAllConnections();
      await new Promise<void>((resolve) => listener.close(() => resolve()));
    }
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('rejects invalid ranges before sending a POST', async () => {
    await expect(runShardVideoInteraction({ ...call, end_s: 0 }, { singleRequest: true })).rejects.toThrow(/invalid shard range/i);
    expect(requests).toEqual([]);
  });

  it('sends just one POST on success', async () => {
    statuses.push(200);
    await expect(runShardVideoInteraction(call, { singleRequest: true })).resolves.toEqual({
      text: 'Offline evidence.', interactionId: 'offline-interaction',
    });
    expect(requests).toEqual(['POST']);
  });

  it.each([400, 503])('surfaces HTTP %s without a second POST', async (status) => {
    statuses.push(status, 200);
    const result = await runShardVideoInteraction(call, { singleRequest: true }).then(() => 'resolved', (error: unknown) => error);
    expect(requests).toEqual(['POST']);
    expect(String(result)).toContain('Offline fixture error');
  });
  it('rejects a redirect rather than replaying the POST', async () => {
    statuses.push(307, 200);
    const result = await runShardVideoInteraction(call, { singleRequest: true })
      .then(() => 'resolved', (error: unknown) => error);
    expect(requests).toEqual(['POST']);
    expect(result).not.toBe('resolved');
  });

  it('rejects partial results rather than opening a continuation POST', async () => {
    statuses.push('continuation', 200);
    const result = await runShardVideoInteraction(call, { singleRequest: true })
      .then(() => 'resolved', (error: unknown) => error);
    expect(requests).toEqual(['POST']);
    expect(String(result)).toMatch(/requires continuation/i);
  });

  it('preserves ordinary retry behavior outside the capped benchmark', async () => {
    statuses.push(503, 200);
    await expect(runShardVideoInteraction(call)).resolves.toMatchObject({ text: 'Offline evidence.' });
    expect(requests).toEqual(['POST', 'POST']);
  });
});
