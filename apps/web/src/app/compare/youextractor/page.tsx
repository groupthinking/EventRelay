import type { Metadata } from 'next';
import Link from 'next/link';
import ContentPageShell, {
  H2_CLASS,
  LINK_CLASS,
  SECTION_CLASS,
} from '@/components/marketing/ContentPageShell';
import FaqJsonLd, { type FaqItem } from '@/components/marketing/FaqJsonLd';
import { workflowProPriceLabel } from '@/lib/billing/checkout-config';

const title = 'UVAI vs YouExtractor: when to use each for YouTube tutorials';
const description =
  'YouExtractor rebuilds a tutorial into project files. UVAI turns a video into tasks with source links and proposed checks when available. A comparison of what each does.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/compare/youextractor' },
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'UVAI',
    url: 'https://uvai.io/compare/youextractor',
    title,
    description,
  },
  twitter: { card: 'summary_large_image', creator: '@groupthinking', title, description },
};

/** Date the YouExtractor column was last checked against youextractor.me. */
const YOUEXTRACTOR_CHECKED = 'December 3, 2026';

const ROWS: readonly { label: string; youextractor: string; uvai: string }[] = [
  {
    label: 'Main output',
    youextractor: 'A project built from the tutorial, delivered as downloadable files',
    uvai: 'A Video Pack: transcript, chapters, keyframes, and tasks with source links and proposed checks when available',
  },
  {
    label: 'Best for',
    youextractor: 'Getting a coding tutorial’s code onto your machine',
    uvai: 'Turning a video into work an agent can pick up, with proposed checks when available',
  },
  {
    label: 'Delivery',
    youextractor: 'ZIP download, one-click GitHub push, Chrome extension',
    uvai: 'Studio workbench, JSON task export, HTTP API, confirmed agent dispatch on Workflow Pro',
  },
  {
    label: 'Models (as stated by each product)',
    youextractor: '“Powered by DeepSeek + Claude 4.5 Sonnet”',
    uvai: 'Gemini 3.8 Flash',
  },
  {
    label: 'Verification',
    youextractor: 'Not stated',
    uvai: 'Checks are proposed and shown as “not run” until someone runs them',
  },
  {
    label: 'Pricing',
    youextractor:
      '1 free extraction, credit packs from $2 for 5 extractions, or Unlimited Pro at $12/month',
    uvai: `Core plan has no price listed; Workflow Pro is ${workflowProPriceLabel(false)} or ${workflowProPriceLabel(true)}`,
  },
  {
    label: 'Source code',
    youextractor: 'Not stated',
    uvai: 'MIT-licensed, self-hostable',
  },
  {
    label: 'Video types',
    youextractor: 'Public YouTube videos with captions',
    uvai: 'Public YouTube videos; transcript quality varies by source',
  },
];

const FAQ: readonly FaqItem[] = [
  {
    question: 'Should I use UVAI or YouExtractor?',
    answer:
      'Use YouExtractor if you want the project files from a coding tutorial as a ZIP or a GitHub push. Use UVAI if you want tasks for you or a coding agent, with source links and proposed checks when available. Review tasks missing citations or checks before execution.',
  },
  {
    question: 'Does UVAI rebuild the code shown in a video?',
    answer:
      'No. UVAI does not promise a runnable copy of what is shown in the video. Exporting a workspace is not proof that the app was recreated, installed, tested, or deployed.',
  },
  {
    question: 'How much does each cost?',
    answer: `As of ${YOUEXTRACTOR_CHECKED}, YouExtractor lists 1 free extraction, credit packs from $2 for 5 extractions, and Unlimited Pro at $12/month. UVAI lists Workflow Pro at ${workflowProPriceLabel(false)} or ${workflowProPriceLabel(true)}; the Core plan has no price listed, and UVAI can be self-hosted under the MIT license.`,
  },
];

export default function CompareYouExtractorPage() {
  return (
    <ContentPageShell crumb="UVAI vs YouExtractor">
      <FaqJsonLd items={FAQ} />
      <header className="mb-10 border-b border-[var(--uvai-border-strong)] pb-8">
        <p className="uvai-label">Comparison</p>
        <h1 className="mt-2 text-3xl font-medium tracking-tight sm:text-4xl">
          UVAI vs YouExtractor
        </h1>
        <p className="mt-4 text-[var(--uvai-ink-soft)] leading-7">
          <strong className="text-[var(--uvai-ink)]">Short answer:</strong> if you want the code
          from a coding tutorial as files you can download or push to GitHub, use{' '}
          <a
            className={LINK_CLASS}
            href="https://youextractor.me"
            target="_blank"
            rel="noopener noreferrer"
          >
            YouExtractor
          </a>
          . If you want tasks for you or a coding agent, with source links and proposed checks when
          available, use UVAI. Review tasks missing citations or checks before execution. They solve
          neighboring problems, and some developers will want both.
        </p>
        <p className="mt-3 text-sm text-[var(--uvai-ink-faint)]">
          UVAI is the product we build, so read this with that in mind. The YouExtractor column
          reflects its home page as of {YOUEXTRACTOR_CHECKED}; check{' '}
          <a
            className={LINK_CLASS}
            href="https://youextractor.me"
            target="_blank"
            rel="noopener noreferrer"
          >
            youextractor.me
          </a>{' '}
          for current details.
        </p>
      </header>

      <div className="space-y-6 text-[var(--uvai-ink-soft)] leading-7">
        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>Side by side</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-[var(--uvai-ink)]">
                  <th className="pb-2 pr-4 font-medium" scope="col"><span className="sr-only">Aspect</span></th>
                  <th className="pb-2 pr-4 font-medium" scope="col">YouExtractor</th>
                  <th className="pb-2 font-medium" scope="col">UVAI</th>
                </tr>
              </thead>
              <tbody className="align-top">
                {ROWS.map((row) => (
                  <tr key={row.label} className="border-t border-[var(--uvai-border)]">
                    <th className="py-2 pr-4 font-medium text-[var(--uvai-ink)]" scope="row">
                      {row.label}
                    </th>
                    <td className="py-2 pr-4">{row.youextractor}</td>
                    <td className="py-2">{row.uvai}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>Choose YouExtractor if</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>You are learning from a coding tutorial and want the project&apos;s files now.</li>
            <li>You want a GitHub push of the generated project in one click.</li>
            <li>You want to try one extraction for free before paying.</li>
          </ul>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>Choose UVAI if</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              You hand work to a coding agent and want tasks with given / when / then checks when
              available, not only code. Review and define missing checks before execution.
            </li>
            <li>You want source timestamps when available, and will review tasks missing citations.</li>
            <li>You want to self-host, or call it from your own pipeline through the API.</li>
          </ul>
          <p className="mt-3 text-sm">
            See the <Link className={LINK_CLASS} href="/youtube-to-agent-tasks">YouTube to agent tasks</Link>{' '}
            page or the <Link className={LINK_CLASS} href="/docs/api">API reference</Link>.
          </p>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>What UVAI does not do</h2>
          <p>
            UVAI does not promise a runnable copy of the code shown in the video. Exporting a
            workspace is not proof that the app was recreated, installed, tested, or deployed. If
            that is the job, start with YouExtractor.
          </p>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>FAQ</h2>
          <dl className="space-y-4">
            {FAQ.map((item) => (
              <div key={item.question}>
                <dt className="font-medium text-[var(--uvai-ink)]">{item.question}</dt>
                <dd className="mt-1">{item.answer}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
    </ContentPageShell>
  );
}
