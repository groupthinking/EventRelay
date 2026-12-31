'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useRef, useState, type ReactNode } from 'react';
import { BookOpen, Clapperboard, Compass, CreditCard, FolderOpen, Menu, Play, X } from 'lucide-react';
import { workspacePaths } from '@/lib/video-workspace';
import { ThemeBar } from './Nav';
import { StudioAuthNavLink } from './StudioAuthNavLink';
import '@/styles/video-workspace.css';

const navigation = {
  '/': ['Discover', Compass],
  '/studio': ['Studio', Clapperboard],
  '/projects': ['My projects', FolderOpen],
  '/pricing': ['Pricing', CreditCard],
  '/docs/api': ['API docs', BookOpen],
} as const;

export default function VideoWorkspace({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [compact, setCompact] = useState(false);
  const drawer = useRef<HTMLDialogElement>(null);
  const here = workspacePaths.find(href => href === path);
  if (!here) return children;

  const links = (
    <nav aria-label="Workspace">
      {workspacePaths.map(href => {
        const [name, Icon] = navigation[href];
        return (
          <Link key={href} href={href} aria-current={path === href ? 'page' : undefined}
            onClick={() => drawer.current?.close()}>
            <Icon size={18} aria-hidden />{name}
          </Link>
        );
      })}
    </nav>
  );

  return (
    <div className="video-workspace" data-compact={compact}>
      <header className="vw-top">
        <button type="button" className="vw-menu" aria-label="Toggle navigation" aria-expanded={!compact}
          onClick={() => setCompact(!compact)}><Menu size={18} /></button>
        <button type="button" className="vw-drawer-toggle" aria-label="Open navigation"
            onClick={() => drawer.current?.showModal()}><Menu size={18} /></button>
        <Link href="/" className="vw-brand" aria-label="UVAI home"><Play size={16} fill="currentColor" />UVAI</Link>
        <span className="vw-breadcrumb">{navigation[here][0]}</span>
        <ThemeBar compact />
        <StudioAuthNavLink />
      </header>
      <dialog ref={drawer} aria-label="Workspace navigation" className="vw-drawer">
        <button type="button" aria-label="Close navigation" onClick={() => drawer.current?.close()}><X size={18} /></button>
        {links}
      </dialog>
      <aside className="vw-side">{links}</aside>
      <div className="vw-content">{children}</div>
    </div>
  );
}
