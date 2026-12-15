'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import {
  ArrowUpRight,
  BookOpen,
  Bot,
  ChevronRight,
  Compass,
  FolderKanban,
  GitBranch,
  Menu,
  Play,
  Plus,
  Rocket,
  Search,
  Workflow,
  X,
} from 'lucide-react';
import { ThemeBar } from '@/components/Nav';
import { StudioAuthNavLink } from '@/components/StudioAuthNavLink';

const workspaceLinks = [
  { href: '/', label: 'Discover', icon: Compass },
  { href: '/studio', label: 'Create studio', icon: Play },
  { href: '/projects', label: 'My projects', icon: FolderKanban },
];
const creationLinks = [
  { href: '/studio?intent=app', label: 'Websites & apps', icon: GitBranch },
  { href: '/studio?intent=agent', label: 'Agents', icon: Bot },
  { href: '/studio?intent=workflow', label: 'Workflows', icon: Workflow },
  { href: '/studio?view=launch', label: 'Launch & grow', icon: Rocket },
];

const mobileQuery = '(max-width: 760px)';
function subscribeViewport(onChange: () => void) {
  const media = window.matchMedia?.(mobileQuery);
  media?.addEventListener('change', onChange);
  return () => media?.removeEventListener('change', onChange);
}
function isMobileViewport() {
  return window.matchMedia?.(mobileQuery).matches ?? false;
}

export default function VideoAppShell({
  children,
  query,
  onQueryChange,
}: {
  children: ReactNode;
  query?: string;
  onQueryChange?: (value: string) => void;
}) {
  const pathname = usePathname();
  const isMobile = useSyncExternalStore(subscribeViewport, isMobileViewport, () => false);
  const [navigationOpen, setNavigationOpen] = useState(false);
  const [compact, setCompact] = useState(false);
  const sidebarRef = useRef<HTMLElement>(null);
  const menuRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!navigationOpen) return;
    const previousOverflow = document.body.style.overflow;
    const menuButton = menuRef.current;
    document.body.style.overflow = 'hidden';
    sidebarRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return () => {
      document.body.style.overflow = previousOverflow;
      menuButton?.focus();
    };
  }, [navigationOpen]);

  function toggleNavigation() {
    if (window.matchMedia('(max-width: 760px)').matches)
      setNavigationOpen((open) => !open);
    else setCompact((value) => !value);
  }

  return (
    <div className="video-app font-sans" data-compact={compact}>
      <a className="video-skip-link" href="#video-main">
        Skip to content
      </a>
      <header className="video-header" inert={navigationOpen}>
        <div className="video-header-brand">
          <button
            ref={menuRef}
            type="button"
            className="video-icon-button"
            aria-label="Toggle navigation"
            aria-expanded={isMobile ? navigationOpen : !compact}
            aria-controls="video-navigation"
            onClick={toggleNavigation}
          >
            <Menu size={21} aria-hidden="true" />
          </button>
          <Link href="/" className="video-brand" aria-label="UVAI home">
            <span className="video-brand-mark">
              <Play size={18} fill="currentColor" aria-hidden="true" />
            </span>
            <strong>UVAI</strong>
          </Link>
        </div>
        {onQueryChange ? (
          <div className="video-header-search" role="search">
            <label htmlFor="video-search" className="sr-only">
              Search videos
            </label>
            <input
              id="video-search"
              type="search"
              value={query ?? ''}
              onChange={(event) => onQueryChange(event.target.value)}
              placeholder="Search videos, ideas, and inspiration"
            />
            <Search size={20} aria-hidden="true" />
          </div>
        ) : (
          <Link className="video-header-search video-search-link" href="/">
            <span>Find your next idea</span>
            <Search size={20} aria-hidden="true" />
          </Link>
        )}
        <div className="video-header-actions">
          <ThemeBar compact showContrastToggle={false} />
          <Link className="video-create-button" href="/studio">
            <Plus size={18} aria-hidden="true" />
            <span>Create</span>
          </Link>
          <StudioAuthNavLink />
        </div>
      </header>
      <div className="video-app-layout">
        {navigationOpen && (
          <button
            className="video-navigation-backdrop"
            type="button"
            aria-label="Close navigation"
            onClick={() => setNavigationOpen(false)}
          />
        )}
        <aside
          ref={sidebarRef}
          id="video-navigation"
          className="video-sidebar"
          data-open={navigationOpen}
          role={navigationOpen ? 'dialog' : undefined}
          aria-modal={navigationOpen || undefined}
          aria-label={navigationOpen ? 'Workspace navigation' : undefined}
          onKeyDown={(event) => {
            if (event.key === 'Escape') setNavigationOpen(false);
            if (navigationOpen && event.key === 'Tab') {
              const controls = Array.from(
                event.currentTarget.querySelectorAll<HTMLElement>(
                  'a[href], button:not(:disabled)',
                ),
              ).filter((element) => element.getClientRects().length > 0);
              const first = controls[0];
              const last = controls.at(-1);
              if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last?.focus();
              } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first?.focus();
              }
            }
          }}
        >
          <button
            type="button"
            className="video-mobile-close video-icon-button"
            onClick={() => setNavigationOpen(false)}
            aria-label="Close navigation"
          >
            <X size={20} />
          </button>
          <nav aria-label="Workspace navigation">
            <div className="video-nav-group">
              {workspaceLinks.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  title={label}
                  aria-current={pathname === href ? 'page' : undefined}
                  onClick={() => setNavigationOpen(false)}
                >
                  <Icon size={20} aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              ))}
            </div>
            <div className="video-nav-group">
              <p className="video-nav-label">Your next creation</p>
              {creationLinks.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  title={label}
                  onClick={() => setNavigationOpen(false)}
                >
                  <Icon size={20} aria-hidden="true" />
                  <span>{label}</span>
                </Link>
              ))}
            </div>
            <div className="video-nav-group">
              <p className="video-nav-label">Resources</p>
              <Link href="/docs/api" title="Documentation">
                <BookOpen size={20} aria-hidden="true" />
                <span>Documentation</span>
              </Link>
              <a
                href="https://github.github.com/gh-aw/"
                target="_blank"
                rel="noopener noreferrer"
                title="GitHub Agentic Workflows"
              >
                <Workflow size={20} aria-hidden="true" />
                <span>GitHub workflows</span>
                <ArrowUpRight size={16} aria-hidden="true" />
              </a>
            </div>
          </nav>
          <div className="video-sidebar-bottom">
            <div className="video-mobile-theme">
              <ThemeBar compact />
            </div>
            <div className="video-pro-note">
              <span className="video-kicker">
                A little inspiration. A lot of possibility.
              </span>
              <p>
                Go from watching
                <br />
                to making.
              </p>
              <Link href="/pricing">
                Explore Pro <ChevronRight size={16} aria-hidden="true" />
              </Link>
            </div>
            <p className="video-sidebar-footer">
              Video in. Possibility out.
              <br />
              <span>© {new Date().getFullYear()} UVAI</span>
            </p>
          </div>
        </aside>
        <div
          id="video-main"
          className="video-main"
          tabIndex={-1}
          inert={navigationOpen}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
