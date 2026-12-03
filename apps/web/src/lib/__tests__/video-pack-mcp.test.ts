import { afterEach, describe, expect, it, vi } from 'vitest';

import { handleVideoPackMcpPost } from '@/lib/video-pack-mcp';

afterEach(() => {
  vi.unstubAllEnvs();
});

function rpc(method: string, params?: unknown, id: number | null = 1): Request {
  return new Request('https://uvai.io/api/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params }),
  });
}

describe('handleVideoPackMcpPost', () => {
  it('lists only the video pack tools', async () => {
    const res = await handleVideoPackMcpPost(rpc('tools/list'), {
      create: vi.fn(),
      read: vi.fn(),
    });
    const body = await res.json();
    expect(body.result.tools.map((tool: { name: string }) => tool.name)).toEqual([
      'video_pack_create',
      'video_pack_read',
    ]);
  });

  it('creates a pack through the pack handler and reports the billable header', async () => {
    const create = vi.fn(async () =>
      Response.json(
        { status: 'processing', data: { video_id: 'auJzb1D-fag' } },
        { status: 202, headers: { 'x-billable-requests': '1' } },
      ),
    );
    const res = await handleVideoPackMcpPost(
      rpc('tools/call', {
        name: 'video_pack_create',
        arguments: { video_url: 'https://www.youtube.com/watch?v=auJzb1D-fag' },
      }),
      { create, read: vi.fn() },
    );
    const body = await res.json();
    const payload = JSON.parse(body.result.content[0].text);
    expect(payload.http_status).toBe(202);
    expect(payload.billable_requests).toBe(1);
    expect(payload.body.data.video_id).toBe('auJzb1D-fag');
    expect(create).toHaveBeenCalledTimes(1);
    const calls = create.mock.calls as unknown as [Request][];
    const inner = calls[0][0];
    expect(inner.method).toBe('POST');
    await expect(inner.json()).resolves.toEqual({
      video_url: 'https://www.youtube.com/watch?v=auJzb1D-fag',
    });
  });

  it('reads a pack without starting one', async () => {
    const read = vi.fn(async (request: Request) => {
      expect(new URL(request.url).searchParams.get('source_hash')).toBe('a'.repeat(64));
      return Response.json(
        { status: 'success', data: { video_id: 'auJzb1D-fag' } },
        { headers: { 'x-billable-requests': '0' } },
      );
    });
    const res = await handleVideoPackMcpPost(
      rpc('tools/call', {
        name: 'video_pack_read',
        arguments: { source_hash: 'a'.repeat(64) },
      }),
      { create: vi.fn(), read },
    );
    const body = await res.json();
    const payload = JSON.parse(body.result.content[0].text);
    expect(payload.billable_requests).toBe(0);
    expect(body.result.isError).toBe(false);
  });

  it('requires EVENTRELAY_API_KEY when that secret is configured', async () => {
    vi.stubEnv('EVENTRELAY_API_KEY', 'pack-secret');
    const create = vi.fn();
    const denied = await handleVideoPackMcpPost(rpc('tools/list'), { create, read: vi.fn() });
    expect(denied.status).toBe(401);
    await expect(denied.json()).resolves.toEqual({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32001, message: 'Invalid API key' },
    });
    expect(create).not.toHaveBeenCalled();

    const allowed = await handleVideoPackMcpPost(
      new Request('https://uvai.io/api/mcp', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': 'pack-secret' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      }),
      { create, read: vi.fn() },
    );
    expect(allowed.status).toBe(200);
    await expect(allowed.json()).resolves.toMatchObject({ result: {} });
  });

  it('marks video_pack_read as isError when the pack envelope status is error', async () => {
    const read = vi.fn(async () =>
      Response.json(
        { status: 'error', error: 'extraction failed' },
        { status: 200, headers: { 'x-billable-requests': '0' } },
      ),
    );
    const res = await handleVideoPackMcpPost(
      rpc('tools/call', {
        name: 'video_pack_read',
        arguments: { video_id: 'auJzb1D-fag' },
      }),
      { create: vi.fn(), read },
    );
    const body = await res.json();
    expect(body.result.isError).toBe(true);
  });
});
