import Nav from '@/components/Nav';
import HomePasteForm from '@/components/home/HomePasteForm';
import DailyVideoCarousel from '@/components/home/DailyVideoCarousel';
import './live-onramp.css';

const STAGES = ['Transcript', 'Chapters', 'Keyframes', 'Tasks', 'Checks', 'Dispatch'] as const;

/** Short on-ramp: one claim, one URL field, one sample button. Everything else lives in Studio. */
export default function LiveOnRamp() {
  return (
    <main className="live-onramp" data-testid="live-onramp">
      <Nav showContrastToggle={false} />
      <section aria-labelledby="home-heading" className="live-onramp-hero">
        <p className="live-onramp-kicker">
          <span className="live-onramp-dot" aria-hidden="true" />
          Live Studio · Universal Video Action Intelligence
        </p>
        <h1 id="home-heading" className="live-onramp-title">
          Paste a video. <em>Watch it turn into work.</em>
        </h1>
        <DailyVideoCarousel />
        <HomePasteForm variant="onramp" />
        <ol className="live-onramp-stages" aria-label="What Studio builds, in order">
          {STAGES.map((stage, index) => (
            <li key={stage} style={{ animationDelay: `${index * 0.35}s` }}>
              <span aria-hidden="true">{String(index + 1).padStart(2, '0')}</span>
              {stage}
            </li>
          ))}
        </ol>
      </section>
    </main>
  );
}
