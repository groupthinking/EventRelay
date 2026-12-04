import { handleVideoPackMcpPost } from '@/lib/video-pack-mcp';

export const runtime = 'nodejs';
export const maxDuration = 60;

/**
 * POST /api/mcp — stateless Video Pack MCP (initialize, tools/list, tools/call).
 * When EVENTRELAY_API_KEY is set, callers must send it as x-api-key or Bearer.
 */
export async function POST(request: Request): Promise<Response> {
  return handleVideoPackMcpPost(request);
}

export function GET(): Response {
  return Response.json(
    {
      name: 'uvai-video-pack',
      transport: 'streamable-http',
      methods: ['POST'],
      tools: ['video_pack_create', 'video_pack_read'],
    },
    { status: 405, headers: { allow: 'POST', 'cache-control': 'no-store' } },
  );
}
