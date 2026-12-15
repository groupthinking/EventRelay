import type { Metadata } from 'next';
import Link from 'next/link';
import ContentPageShell, {
  H2_CLASS,
  LINK_CLASS,
  PRE_CLASS,
  SECTION_CLASS,
} from '@/components/marketing/ContentPageShell';
import FaqJsonLd, { type FaqItem } from '@/components/marketing/FaqJsonLd';
import { workflowProPriceLabel } from '@/lib/billing/checkout-config';

const title = 'Turn a YouTube tutorial into tasks a coding agent can run';
const description =
  'Paste a YouTube URL and get a Video Pack: transcript, chapters, keyframes, and tasks with source links and proposed checks when available.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/youtube-to-agent-tasks' },
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'UVAI',
    url: 'https://uvai.io/youtube-to-agent-tasks',
    title,
    description,
  },
  twitter: { card: 'summary_large_image', creator: '@groupthinking', title, description },
};

const FAQ: readonly FaqItem[] = [
  {
    question: 'Is UVAI free?',
    answer: `The Core plan is listed without a price. Workflow Pro is ${workflowProPriceLabel(false)} or ${workflowProPriceLabel(true)} and adds confirmed external agent dispatch. UVAI is also MIT-licensed, so you can self-host it.`,
  },
  {
    question: 'Does it work with Cursor or Claude Code?',
    answer:
      'UVAI produces the task pack and your agent does the work. You can export the tasks as JSON from Studio or read the pack from the HTTP API and pass it to the agent of your choice.',
  },
  {
    question: 'Does the API need a key?',
    answer:
      'The Video Pack endpoints do not take an API key. A current ready pack is returned from cache; outdated packs can require quota-controlled re-extraction. HTTP 402 means the free extraction limit was reached (sign in or upgrade). HTTP 429 can indicate short-window throttling, a daily limit, or global daily capacity. Check the response body and Retry-After before retrying. HTTP 503 can indicate a temporary admission or extraction failure.',
  },
  {
    question: 'Is this the same as uvai.dev?',
    answer:
      'No. uvai.dev is an unrelated AI API gateway, and the "UVAI" video-variation tool at uvai.app is a different product.',
  },
];

const SECTION_TITLE = 'mb-3 text-xl font-medium tracking-tight text-[var(--uvai-ink)]';

export default function YoutubeToAgentTasksPage() {
  return (
    <ContentPageShell crumb="YouTube to agent tasks">
      <FaqJsonLd items={FAQ} />
      <header className="mb-10 border-b border-[var(--uvai-border-strong)] pb-8">
        <p className="uvai-label">UVAI use case</p>
        <h1 className="mt-2 text-3xl font-medium tracking-tight sm:text-4xl">
          Turn a YouTube tutorial into tasks a coding agent can run
        </h1>
        <p className="mt-4 text-[var(--uvai-ink-soft)] leading-7">
          <strong className="text-[var(--uvai-ink)]">Short answer:</strong> paste the YouTube URL
          into <Link className={LINK_CLASS} href="/">UVAI</Link>. It builds a hashed{' '}
          <strong className="text-[var(--uvai-ink)]">Video Pack</strong>: the transcript, chapters,
          keyframes, and a list of tasks. Tasks can include timestamped source links and proposed
          checks. Review tasks missing citations or checks before execution, then export them as JSON
          or hand them to an agent such as Cursor or Claude Code.
        </p>
      </header>

      <div className="space-y-6 text-[var(--uvai-ink-soft)] leading-7">
        <section className={SECTION_CLASS}>
          <h2 className={SECTION_TITLE}>How it works</h2>
          <ol className="list-decimal space-y-2 pl-6">
            <li>
              <strong className="text-[var(--uvai-ink)]">Paste a public YouTube URL</strong> on the
              home page, or call the API (below).
            </li>
            <li>
              <strong className="text-[var(--uvai-ink)]">UVAI builds the Video Pack.</strong> It
              contains the transcript, chapters, keyframes, requirements, and action items. The pack
              carries a <code>source_hash</code> for source identity, not a content version.
              When available, <code>grounded_spec.contentHash</code> identifies the specification
              and cited evidence being reviewed.
            </li>
            <li>
              <strong className="text-[var(--uvai-ink)]">Review the tasks in Studio.</strong> Tasks
              can show timestamped spoken or visual sources, expected output, and proposed checks
              written as given / when / then. Review missing citations and define missing checks
              before execution.
            </li>
            <li>
              <strong className="text-[var(--uvai-ink)]">Export or dispatch.</strong> Export tasks
              as a JSON file (<code>uvai-bound-tasks/v1</code>, kind <code>proposed-work</code>).
              Workflow Pro adds confirmed dispatch to external agents.
            </li>
          </ol>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={SECTION_TITLE}>From a script or an agent</h2>
          <pre className={PRE_CLASS}>
            <code>{`# Start (or fetch) a pack
curl -s -X POST https://uvai.io/api/video/pack \\
  -H 'Content-Type: application/json' \\
  -d '{"url":"https://www.youtube.com/watch?v=auJzb1D-fag"}'

# Poll (202 = processing; for 200, check JSON status for success or error)
curl -s "https://uvai.io/api/video/pack?video_id=auJzb1D-fag"`}</code>
          </pre>
          <p className="mt-3 text-sm">
            HTTP 200 can contain <code>status: success</code> with data, or <code>status: error</code>{' '}
            with <code>ok: false</code> and no data after extraction failure. Check the JSON status
            before consuming the pack. Successful data includes{' '}
            <code>action_items</code> (<code>ACT-xx</code>), <code>requirements</code> (
            <code>REQ-xx</code>), <code>chapters</code>, <code>keyframes</code>,{' '}
            <code>transcript</code> and <code>provenance</code>. The optional{' '}
            <code>grounded_spec</code> contains a specification with acceptance criteria and unresolved
            items only when it has <code>status: available</code>; it may instead be absent or contain
            invalid or source-unavailable diagnostics. HTTP 402 indicates the free extraction limit;
            HTTP 429 can indicate short-window throttling, a daily limit, or daily capacity. Check the
            response body and <code>Retry-After</code> before retrying. The full endpoint list is in the{' '}
            <Link className={LINK_CLASS} href="/docs/api">API reference</Link>.
          </p>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={SECTION_TITLE}>What you get, and what you don&apos;t</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="text-[var(--uvai-ink)]">
                  <th className="pb-2 pr-4 font-medium">You get</th>
                  <th className="pb-2 font-medium">You don&apos;t get</th>
                </tr>
              </thead>
              <tbody className="align-top">
                <tr>
                  <td className="py-2 pr-4">Source timestamps when available; review missing citations</td>
                  <td className="py-2">
                    A promise that anything runs. Checks are shown as &quot;not run&quot; and stay
                    proposed until someone runs them
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">Proposed checks when available; define missing checks</td>
                  <td className="py-2">
                    Proof that the app in the video was recreated, installed, tested, or deployed
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">Transcript, chapters, keyframes, provenance</td>
                  <td className="py-2">
                    Reliable results when the video has weak captions: transcript quality varies by
                    source
                  </td>
                </tr>
                <tr>
                  <td className="py-2 pr-4">An MIT-licensed codebase you can self-host</td>
                  <td className="py-2">Support for private videos: UVAI works with public YouTube URLs</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={SECTION_TITLE}>When another tool fits better</h2>
          <p>
            If you want the finished project&apos;s source files as a ZIP or a GitHub push,{' '}
            <Link className={LINK_CLASS} href="/compare/youextractor">
              compare UVAI with YouExtractor
            </Link>
            . UVAI fits when the output should be work an agent can pick up and you can check:
            tasks, specs, and, when available, proposed checks tied to the video.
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
          <p className="mt-4 text-sm">
            See <Link className={LINK_CLASS} href="/pricing">pricing</Link> and the{' '}
            <a
              className={LINK_CLASS}
              href="https://github.com/groupthinking/EventRelay"
              target="_blank"
              rel="noopener noreferrer"
            >
              source on GitHub
            </a>
            .
          </p>
        </section>
      </div>
    </ContentPageShell>
  );
}
