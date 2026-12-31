/** Compiled for explicitly selected preview builds. Production keeps its existing routes. */
export const videoWorkspace = process.env.NEXT_PUBLIC_VIDEO_WORKSPACE === '1';

export const workspacePaths = ['/', '/studio', '/pricing', '/docs/api', '/projects'] as const;

export function usesVideoWorkspace(pathname: string) {
  return videoWorkspace && workspacePaths.some(path => path === pathname);
}
