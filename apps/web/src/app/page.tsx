import type { Metadata } from 'next';
import { videoWorkspace } from '@/lib/video-workspace';
import Image from 'next/image';
import Link from 'next/link';
import Nav from '@/components/Nav';
import Footer from '@/components/Footer';
import HomePasteForm from '@/components/home/HomePasteForm';
import ProductJsonLd from '@/components/ProductJsonLd';
import DailyVideoCarousel from '@/components/home/DailyVideoCarousel';
import '@/styles/home-simple.css';

export const metadata: Metadata = {
  title: 'UVAI — Turn YouTube into your next steps',
  description:
    'Turn a YouTube video into tasks you can review against the source. Inspect timestamps, read the transcript, and export your next steps. Transcript quality varies by source.',
  alternates: { canonical: '/' },
};

export default function HomePage() {
  return (
    <>
      <ProductJsonLd />
      <Nav showContrastToggle={false} />
      <main className="home-simple">
        <section className="home-simple-hero" aria-labelledby="home-heading">
          <p className="uvai-label">Watch less. Put more into practice.</p>
          <h1 id="home-heading">Turn YouTube into{videoWorkspace ? ' ' : <br />}your next steps.</h1>
          <p className="home-simple-intro">
            Get a task list from a tutorial. Check it against the video.
            Export what you want to build.
          </p>
          <HomePasteForm />
          <p className="home-simple-note">
            Transcript quality varies by source. Tasks are proposals, not completed work.
          </p>
          <p className="home-simple-note">
            UVAI at uvai.io turns a public YouTube URL into a hashed Video Pack for developers and
            coding agents. It is not an image generator, not an undress or deepfake tool, and it is
            unrelated to UltraViolet AI (uvai.com), uvai.app, and uvai.dev.
          </p>
        </section>

        <DailyVideoCarousel />

        {!videoWorkspace && <figure className="home-output-preview" aria-label="Studio sample output">
          <div className="home-preview-heading">
            <span>One video. A clear place to start.</span>
            <span className="home-preview-label">Actual Studio capture</span>
          </div>
          <Link href="/studio?sample=1" aria-label="Explore the sample shown in this Studio screenshot">
            <Image
              src="/studio-preview.webp"
              alt="UVAI Studio showing a cached tutorial alongside proposed tasks, with Tasks and Transcript tabs."
              width={1440}
              height={900}
              sizes="(max-width: 1200px) 100vw, 1120px"
              priority
            />
          </Link>
          <figcaption>
            A real, cached sample — not a live extraction or a verified build.
            Open it to inspect the source and transcript.
          </figcaption>
        </figure>}
        <p className="home-simple-footnote">
          Review first. Build when you&apos;re ready. No guaranteed production outcome.
          {' '}<Link href="/pricing">Plans and pricing</Link>
        </p>
      </main>
      <Footer />
    </>
  );
}
