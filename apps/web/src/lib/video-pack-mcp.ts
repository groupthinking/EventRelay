import { timingSafeEqual } from 'node:crypto';

import { handleIdentityPackGet, handleIdentityPackPost } from '@/lib/video-pack';

/**
 * Stateless Streamable HTTP MCP for Video Pack create/read.
 *
 * Tools call the same pack handlers as `/api/video/pack`, so a create still
 * passes daily admission before Gemini starts. This server does not expose
 * transcript, scrape, or crawl tools.
 */

const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05'] as const;
const SERVER_NAME = 'uvai-video-pack';
const SERVER_VERSION = '1.0.0';

type JsonRpcId = string | number | null;

interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: JsonRpcId;
  method?: unknown;
  params?: unknown;
}

export interface VideoPackMcpHandlers {
  create: (request: Request) => Promise<Response>;
  read: (request: Request) => Promise<Response>;
}

const TOOLS = [
  {
    name: 'video_pack_create',
    description:
      'Start or reuse a UVAI Video Pack for one YouTube URL. A new Gemini extraction is one billable request and uses the daily pack admission limit. A stored pack is free.',
    inputSchema: {
      type: 'object',
      properties: {
        video_url: {
          type: 'string',
          description: 'Public YouTube watch, youtu.be, embed, or shorts URL.',
        },
      },
      required: ['video_url'],
      additionalProperties: false,
    },
  },
  {
    name: 'video_pack_read',
    description:
      'Read a stored Video Pack by YouTube URL, video id, or source hash. Does not start extraction.',
    inputSchema: {
      type: 'object',
      properties: {
        video_url: { type: 'string', description: 'YouTube URL for the pack.' },
        video_id: { type: 'string', description: '11-character YouTube video id.' },
        source_hash: { type: 'string', description: '64-character hex pack source hash.' },
      },
      additionalProperties: false,
    },
  },
] as const;

function json(body: unknown, status = 200, extraHeaders?: HeadersInit): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      ...Object.fromEntries(new Headers(extraHeaders).entries()),
    },
  });
}

function rpcResult(id: JsonRpcId, result: unknown): Response {
  return json({ jsonrpc: '2.0', id, result });
}

function rpcError(id: JsonRpcId, code: number, message: string): Response {
  return json({ jsonrpc: '2.0', id, error: { code, message } });
}

function apiKeyMatches(provided: string, expected: string): boolean {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length || left.length === 0) return false;
  return timingSafeEqual(left, right);
}

export function authorizeVideoPackMcp(request: Request): Response | null {
  const expected = process.env.EVENTRELAY_API_KEY?.trim() ?? '';
  if (!expected) return null;
  const header = request.headers.get('x-api-key')?.trim() ?? '';
  const bearer = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim() ?? '';
  const provided = header || bearer;
  if (!apiKeyMatches(provided, expected)) {
    // Keep HTTP 401 and use the JSON-RPC error envelope so MCP clients can parse it.
    return json({ jsonrpc: '2.0', id: null, error: { code: -32001, message: 'Invalid API key' } }, 401);
  }
  return null;
}

function toolArgs(params: unknown): Record<string, unknown> {
  if (!params || typeof params !== 'object') return {};
  const args = (params as { arguments?: unknown }).arguments;
  if (!args || typeof args !== 'object' || Array.isArray(args)) return {};
  return args as Record<string, unknown>;
}

function stringArg(args: Record<string, unknown>, key: string): string {
  const value = args[key];
  return typeof value === 'string' ? value.trim() : '';
}

async function packToolResult(response: Response): Promise<unknown> {
  const billable = response.headers.get('x-billable-requests') ?? '0';
  let body: unknown = null;
  try {
    body = await response.json();
  } catch {
    body = null;
  }
  const payload = {
    http_status: response.status,
    billable_requests: billable === '1' ? 1 : 0,
    body,
  };
  const packStatus =
    body && typeof body === 'object' && !Array.isArray(body)
      ? String((body as { status?: unknown }).status ?? '')
      : '';
  return {
    content: [{ type: 'text', text: JSON.stringify(payload) }],
    // Stored extraction failures return HTTP 200 with body.status === 'error'.
    isError: response.status >= 400 || packStatus === 'error',
  };
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
  request: Request,
  handlers: VideoPackMcpHandlers,
): Promise<unknown> {
  const cookie = request.headers.get('cookie') ?? '';
  if (name === 'video_pack_create') {
    const videoUrl = stringArg(args, 'video_url');
    if (!videoUrl) {
      return {
        content: [{ type: 'text', text: 'video_url is required' }],
        isError: true,
      };
    }
    const inner = new Request('https://uvai.io/api/video/pack', {
      method: 'POST',
      headers: { 'content-type': 'application/json', cookie },
      body: JSON.stringify({ video_url: videoUrl }),
    });
    return packToolResult(await handlers.create(inner));
  }
  if (name === 'video_pack_read') {
    const params = new URLSearchParams();
    const videoUrl = stringArg(args, 'video_url');
    const videoId = stringArg(args, 'video_id');
    const sourceHash = stringArg(args, 'source_hash');
    if (!videoUrl && !videoId && !sourceHash) {
      return {
        content: [{ type: 'text', text: 'video_url, video_id, or source_hash is required' }],
        isError: true,
      };
    }
    if (videoUrl) params.set('video_url', videoUrl);
    if (videoId) params.set('video_id', videoId);
    if (sourceHash) params.set('source_hash', sourceHash);
    const inner = new Request(`https://uvai.io/api/video/pack?${params.toString()}`, {
      method: 'GET',
      headers: { cookie },
    });
    return packToolResult(await handlers.read(inner));
  }
  return null;
}

function negotiatedProtocol(params: unknown): string {
  const requested =
    params && typeof params === 'object' && typeof (params as { protocolVersion?: unknown }).protocolVersion === 'string'
      ? (params as { protocolVersion: string }).protocolVersion
      : '';
  if ((PROTOCOL_VERSIONS as readonly string[]).includes(requested)) return requested;
  return PROTOCOL_VERSIONS[1];
}

export async function handleVideoPackMcpPost(
  request: Request,
  handlers: VideoPackMcpHandlers = {
    create: handleIdentityPackPost,
    read: handleIdentityPackGet,
  },
): Promise<Response> {
  const denied = authorizeVideoPackMcp(request);
  if (denied) return denied;

  let message: unknown;
  try {
    message = await request.json();
  } catch {
    return rpcError(null, -32700, 'Parse error');
  }
  if (Array.isArray(message) || !message || typeof message !== 'object') {
    return rpcError(null, -32600, 'Invalid request');
  }
  const rpc = message as JsonRpcRequest;
  if (rpc.jsonrpc !== '2.0' || typeof rpc.method !== 'string') {
    return rpcError(rpc.id ?? null, -32600, 'Invalid request');
  }
  const id = rpc.id ?? null;
  const isNotification = !Object.prototype.hasOwnProperty.call(rpc, 'id');
  if (isNotification) {
    return new Response(null, { status: 202, headers: { 'cache-control': 'no-store' } });
  }

  switch (rpc.method) {
    case 'initialize':
      return rpcResult(id, {
        protocolVersion: negotiatedProtocol(rpc.params),
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: SERVER_NAME, version: SERVER_VERSION },
      });
    case 'ping':
      return rpcResult(id, {});
    case 'tools/list':
      return rpcResult(id, { tools: TOOLS });
    case 'tools/call': {
      const params = rpc.params;
      const name =
        params && typeof params === 'object' && typeof (params as { name?: unknown }).name === 'string'
          ? (params as { name: string }).name
          : '';
      const result = await callTool(name, toolArgs(params), request, handlers);
      if (!result) return rpcError(id, -32602, `Unknown tool: ${name}`);
      return rpcResult(id, result);
    }
    default:
      return rpcError(id, -32601, `Method not found: ${rpc.method}`);
  }
}
