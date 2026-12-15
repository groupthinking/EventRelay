'use client';

import { useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Bot,
  Code2,
  Eye,
  FileText,
  Play,
  Rocket,
  Workflow,
} from 'lucide-react';
import VideoAppShell from '@/components/VideoAppShell';
import HomePasteForm from './HomePasteForm';
import DailyVideoCarousel from './DailyVideoCarousel';

export default function VideoLibrary() {
  const [query, setQuery] = useState('');
  return (
    <VideoAppShell query={query} onQueryChange={setQuery}>
      <main className="video-discover">
        <section className="video-intro" aria-labelledby="home-heading">
          <div className="video-intro-heading">
            <span className="video-kicker">LESS WATCHING. MORE MAKING.</span>
            <Link href="/studio?sample=1">
              See it in action <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
          <h1 id="home-heading">Your next big thing is in a video.</h1>
          <p>
            Turn what you watch into something people can use. Apps, agents,
            workflows—and a plan to launch.
          </p>
          <HomePasteForm />
          <div className="video-journey" aria-label="Video to launch process">
            <span>
              <Play size={16} aria-hidden="true" />
              YouTube
            </span>
            <ArrowRight size={14} aria-hidden="true" />
            <span>
              <FileText size={16} aria-hidden="true" />
              Transcript + vision
            </span>
            <ArrowRight size={14} aria-hidden="true" />
            <span>
              <Code2 size={16} aria-hidden="true" />
              Build
            </span>
            <ArrowRight size={14} aria-hidden="true" />
            <span>
              <Rocket size={16} aria-hidden="true" />
              Launch & grow
            </span>
          </div>
        </section>
        <section
          className="video-creation-types"
          aria-label="Choose what to create"
        >
          <Link href="/studio?intent=app">
            <Code2 size={21} aria-hidden="true" />
            <div>
              <strong>Websites & apps</strong>
              <span>From walkthrough to working idea</span>
            </div>
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
          <Link href="/studio?intent=agent">
            <Bot size={21} aria-hidden="true" />
            <div>
              <strong>AI agents</strong>
              <span>Turn know-how into instructions</span>
            </div>
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
          <Link href="/studio?intent=workflow">
            <Workflow size={21} aria-hidden="true" />
            <div>
              <strong>Workflows</strong>
              <span>Make a process repeatable</span>
            </div>
            <ArrowRight size={17} aria-hidden="true" />
          </Link>
        </section>
        <DailyVideoCarousel query={query} />
        <section
          className="video-sample-feature"
          aria-labelledby="sample-heading"
        >
          <Link
            href="/studio?sample=1"
            className="video-sample-image"
            aria-label="Open the cached video sample"
          >
            {/* This image is the actual bundled source frame, not a generated project preview. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/sample-pack/auJzb1D-fag/178.jpg"
              alt="Source frame from the cached example video"
              width={480}
              height={270}
              onError={(event) => {
                event.currentTarget.src =
                  'https://i.ytimg.com/vi/auJzb1D-fag/hqdefault.jpg';
                event.currentTarget.onerror = null;
              }}
            />
            <span>
              <Play size={22} fill="currentColor" aria-hidden="true" />
            </span>
          </Link>
          <div>
            <span className="video-kicker">START WITH REAL EVIDENCE</span>
            <h2 id="sample-heading">Take the studio for a spin.</h2>
            <p>
              Explore an extracted video with its transcript, visual evidence,
              code, and proposed tasks. No setup needed.
            </p>
            <Link href="/studio?sample=1">
              Open sample workspace <ArrowRight size={17} aria-hidden="true" />
            </Link>
            <small>
              Cached source analysis. Not a live extraction or a deployed app.
            </small>
          </div>
          <Eye size={32} className="video-sample-symbol" aria-hidden="true" />
        </section>
        <footer className="video-discover-footer">
          <span>Inspired by a video. Built by you.</span>
          <span>Review the evidence. Tasks are proposals, not completed work.</span>
        </footer>
      </main>
    </VideoAppShell>
  );
}
