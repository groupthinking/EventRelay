'use client';

import { FormEvent, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Link2, Sparkles } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { submitHomePaste } from '@/lib/studio-handoff';

/**
 * Sell-page paste field. Does not load the workbench bundle.
 * Validates a YouTube URL, kicks pack emit, then router.push('/studio?video=').
 */
export default function HomePasteForm() {
  const router = useRouter();
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const helpId = error ? 'home-youtube-url-error' : 'home-youtube-url-help';

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const href = submitHomePaste(value);
    if (!href) {
      setError('Need a valid YouTube URL.');
      return;
    }
    setError('');
    router.push(href);
  };

  return (
    <form
      onSubmit={onSubmit}
      toolname="extract_youtube_video_pack"
      tooldescription="Open UVAI Studio and extract a structured Video Pack, transcript, chapters, and agent workflow from a YouTube URL"
      className="home-paste-form video-paste-form"
    >
      <label htmlFor="home-youtube-url" className="uvai-label mb-2 block text-left">
        YouTube URL
      </label>
      <div className="home-paste-input">
        <Link2 size={18} aria-hidden="true" className="template-source-icon" />
        <input
          id="home-youtube-url"
          name="youtubeUrl"
          value={value}
          onChange={(event) => { setValue(event.target.value); setError(''); }}
          onKeyDown={(event) => { if (event.key === 'Enter' && (event.nativeEvent.isComposing || event.keyCode === 229)) event.preventDefault(); }}
          placeholder="Paste a YouTube link"
          autoComplete="off"
          inputMode="url"
          aria-invalid={Boolean(error)}
          aria-describedby={helpId}
          className="uvai-input min-w-0 flex-1 font-mono text-sm"
        />
        <Link
          href="/studio?sample=1"
          className="home-sample-link"
          data-testid="home-try-sample"
          title="Try a cached real pack — no sign-in"
        >
          <Sparkles size={16} aria-hidden="true" />
          <span>Try a sample</span>
          <span className="sr-only"> — cached real pack, no sign-in</span>
        </Link>
        <button
          type="submit"
          className="uvai-btn uvai-btn-primary"
        >
          <span>Start creating</span>
          <ArrowRight size={18} aria-hidden="true" />
        </button>
      </div>
      {error ? (
        <p id="home-youtube-url-error" className="mt-2 text-left text-sm font-medium" style={{ color: 'var(--uvai-danger)' }} role="alert">
          {error}
        </p>
      ) : (
        <p id="home-youtube-url-help" className="mt-2 text-left text-xs" style={{ color: 'var(--uvai-ink-faint)' }}>
          Start with a tutorial, walkthrough, or process recording.
        </p>
      )}
    </form>
  );
}
