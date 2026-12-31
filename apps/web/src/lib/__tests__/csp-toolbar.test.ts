import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const nextConfigPath = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../next.config.js',
);

function extractCspString(source: string): string {
  const match = source.match(
    /const contentSecurityPolicy = \[([\s\S]*?)\]\.join\('; '\);/,
  );
  if (!match) {
    throw new Error('contentSecurityPolicy not found in next.config.js');
  }
  const directives = [...match[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
  if (directives.length === 0) {
    throw new Error('contentSecurityPolicy has no directive strings');
  }
  return directives.join('; ');
}

function parseCspDirectives(csp: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const part of csp.split(';')) {
    const tokens = part.trim().split(/\s+/).filter(Boolean);
    if (tokens.length === 0) continue;
    const [directive, ...sources] = tokens;
    map.set(directive, sources);
  }
  return map;
}

describe('CSP allows the Vercel Toolbar without removing existing restrictions', () => {
  const directives = parseCspDirectives(extractCspString(readFileSync(nextConfigPath, 'utf8')));

  it.each(['script-src', 'connect-src', 'img-src', 'frame-src', 'style-src', 'font-src'])(
    'allows the toolbar origin in %s',
    (directive) => expect(directives.get(directive)).toContain('https://vercel.live'),
  );

  it('allows toolbar live updates, avatars, and fonts', () => {
    expect(directives.get('connect-src')).toContain('wss://ws-us3.pusher.com');
    expect(directives.get('img-src')).toContain('https://vercel.com');
    expect(directives.get('font-src')).toContain('https://assets.vercel.com');
  });

  it('retains the restrictive defaults and existing checkout sources', () => {
    expect(directives.get('default-src')).toEqual(["'self'"]);
    expect(directives.get('object-src')).toEqual(["'none'"]);
    expect(directives.get('frame-ancestors')).toEqual(["'none'"]);
    expect(directives.get('script-src')).toContain('https://js.stripe.com');
    expect(directives.get('frame-src')).toContain('https://challenges.cloudflare.com');
    for (const sources of directives.values()) expect(sources).not.toContain('*');
  });
});
