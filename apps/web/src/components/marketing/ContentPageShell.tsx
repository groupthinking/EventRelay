import type { ReactNode } from 'react';
import Link from 'next/link';
import Nav from '@/components/Nav';
import Footer from '@/components/Footer';

interface ContentPageShellProps {
  /** Breadcrumb trail label for the current page. */
  crumb: string;
  children: ReactNode;
}

/** Shared frame for static, server-rendered content pages. */
export default function ContentPageShell({ crumb, children }: ContentPageShellProps) {
  return (
    <div className="min-h-screen bg-[var(--uvai-bg)] text-[var(--uvai-ink)]">
      <Nav variant="rail" defaultCollapsed={false} />
      <main className="mx-auto max-w-3xl px-6 py-16">
        <nav aria-label="Breadcrumb" className="mb-6 text-xs text-[var(--uvai-ink-faint)]">
          <ol className="flex items-center gap-2">
            <li>
              <Link className="hover:text-[var(--uvai-ink)] hover:underline" href="/">
                Home
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page" className="font-medium text-[var(--uvai-ink)]">
              {crumb}
            </li>
          </ol>
        </nav>
        {children}
      </main>
      <Footer />
    </div>
  );
}

export const SECTION_CLASS =
  'rounded-xl border border-[var(--uvai-border)] bg-[var(--uvai-surface)] p-6';
export const H2_CLASS =
  'mb-3 text-xl font-medium tracking-tight text-[var(--uvai-ink)]';
export const LINK_CLASS =
  'text-[var(--uvai-accent-ink,var(--uvai-accent))] underline-offset-4 hover:underline';
export const PRE_CLASS =
  'overflow-x-auto rounded-md border border-[var(--uvai-border)] bg-[var(--uvai-bg)] p-3 text-xs text-[var(--uvai-ink-soft)]';
