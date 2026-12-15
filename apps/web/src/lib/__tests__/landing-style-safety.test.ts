// @vitest-environment jsdom
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import HomePage from '@/app/page';

vi.mock('next/navigation', () => ({ usePathname: () => '/', useRouter: () => ({ push: vi.fn() }) }));
vi.mock('next-auth/react', () => ({ useSession: () => ({ data: null, status: 'unauthenticated' }) }));

beforeEach(() => vi.stubGlobal('React', React));
afterEach(() => vi.unstubAllGlobals());

function renderHome() {
  return new DOMParser().parseFromString(renderToStaticMarkup(React.createElement(HomePage)), 'text/html');
}

describe('landing style safety', () => {
  it('keeps one clear heading and a YouTube URL to Studio workflow', () => {
    const document = renderHome();
    expect(document.querySelectorAll('h1')).toHaveLength(1);
    expect(document.querySelector('h1')?.textContent).toBe('Your next big thing is in a video.');
    expect(document.querySelector('label[for="home-youtube-url"]')?.textContent).toBe('YouTube URL');
    expect(document.querySelector('a[href="/studio?sample=1"]')).not.toBeNull();
  });

  it('promises review of proposed work instead of completed work', () => {
    const document = renderHome();
    expect(document.body.textContent).toContain('Tasks are proposals, not completed work.');
    expect(document.body.textContent).toContain('Review the evidence.');
    expect(document.body.textContent).toContain('Not a live extraction or a deployed app.');
  });
});
