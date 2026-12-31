import type { Metadata } from 'next';
import Link from 'next/link';
import ContentPageShell, {
  H2_CLASS,
  LINK_CLASS,
  PRE_CLASS,
  SECTION_CLASS,
} from '@/components/marketing/ContentPageShell';
import FaqJsonLd, { type FaqItem } from '@/components/marketing/FaqJsonLd';

const title = 'MCP server: turn a YouTube video into a task pack for coding agents';
const description =
  'UVAI runs a Video Pack MCP server at https://uvai.io/api/mcp. It turns a public YouTube URL into a hashed Video Pack that Cursor, Claude Code, or another MCP client can read.';

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: '/mcp-youtube-video-pack' },
  robots: { index: true, follow: true },
  openGraph: {
    type: 'website',
    locale: 'en_US',
    siteName: 'UVAI',
    url: 'https://uvai.io/mcp-youtube-video-pack',
    title,
    description,
  },
  twitter: { card: 'summary_large_image', creator: '@groupthinking', title, description },
};

const FAQ: readonly FaqItem[] = [
  {
    question: 'Is there an MCP server that turns YouTube videos into tasks for coding agents?',
    answer:
      'Yes. UVAI exposes a Video Pack MCP server at https://uvai.io/api/mcp over Streamable HTTP JSON. Tools video_pack_create and video_pack_read return a hashed Video Pack: transcript, chapters, keyframes, and source-linked tasks with proposed checks.',
  },
  {
    question: 'Does the MCP server need an API key?',
    answer:
      'When EVENTRELAY_API_KEY is set on the deployment, send it as x-api-key or Authorization: Bearer. When that secret is unset, the MCP route accepts unauthenticated JSON-RPC posts. Create still uses the same admission gate as POST /api/video/pack.',
  },
  {
    question: 'How is this different from a YouTube transcript MCP server?',
    answer:
      'Most YouTube MCP servers return the transcript. UVAI returns the transcript plus chapters, keyframes, and timestamped tasks with proposed checks. Checks are proposed and stay unrun until they are run.',
  },
];

export default function McpYoutubeVideoPackPage() {
  return (
    <ContentPageShell crumb="MCP YouTube Video Pack">
      <FaqJsonLd items={FAQ} />
      <header className="mb-10 border-b border-[var(--uvai-border-strong)] pb-8">
        <p className="uvai-label">UVAI MCP</p>
        <h1 className="mt-2 text-3xl font-medium tracking-tight sm:text-4xl">
          MCP server: turn a YouTube video into a task pack for coding agents
        </h1>
        <p className="mt-4 text-[var(--uvai-ink-soft)] leading-7">
          <strong className="text-[var(--uvai-ink)]">Short answer:</strong> UVAI runs a Video Pack
          MCP server at{' '}
          <code>https://uvai.io/api/mcp</code> (Streamable HTTP JSON). It turns a public YouTube URL
          into a hashed <strong className="text-[var(--uvai-ink)]">Video Pack</strong>: transcript,
          chapters, keyframes, and source-linked tasks with proposed checks, which Cursor, Claude
          Code, or another MCP client can read.
        </p>
      </header>

      <div className="space-y-6 text-[var(--uvai-ink-soft)] leading-7">
        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>Tools</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>
              <code>video_pack_create</code>: starts or reuses a Video Pack for a YouTube URL.
              Requires <code>video_url</code>. Uses the same admission gate as POST /api/video/pack.
            </li>
            <li>
              <code>video_pack_read</code>: reads an existing pack by <code>video_url</code>,{' '}
              <code>video_id</code>, or <code>source_hash</code>. Does not start extraction.
            </li>
          </ul>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>Client config</h2>
          <pre className={PRE_CLASS}>
            <code>{`{
  "mcpServers": {
    "uvai": {
      "url": "https://uvai.io/api/mcp"
    }
  }
}`}</code>
          </pre>
          <p className="mt-3 text-sm">
            POST JSON-RPC to that URL. GET returns HTTP 405 with the tool list. When{' '}
            <code>EVENTRELAY_API_KEY</code> is set on the deployment, send it as <code>x-api-key</code>{' '}
            or <code>Authorization: Bearer</code>.
          </p>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>How it differs from YouTube transcript MCP servers</h2>
          <p>
            Most YouTube MCP servers return the transcript. UVAI returns the transcript plus
            chapters, keyframes, and timestamped tasks with proposed checks. Checks are proposed and
            stay unrun until they are run. The server does not scrape the web and does not generate
            transcripts.
          </p>
        </section>

        <section className={SECTION_CLASS}>
          <h2 className={H2_CLASS}>Limits</h2>
          <ul className="list-disc space-y-2 pl-6">
            <li>Public YouTube videos only. Transcript quality varies by source.</li>
            <li>
              A new extraction is one billable request and uses the daily pack admission limit. A
              stored pack is free.
            </li>
            <li>
              When <code>EVENTRELAY_API_KEY</code> is set on the deployment, send it as{' '}
              <code>x-api-key</code> or <code>Authorization: Bearer</code>.
            </li>
            <li>Checks are proposed and stay unrun until they are run.</li>
          </ul>
          <p className="mt-3 text-sm">
            Source:{' '}
            <a
              className={LINK_CLASS}
              href="https://github.com/groupthinking/EventRelay"
              target="_blank"
              rel="noopener noreferrer"
            >
              github.com/groupthinking/EventRelay
            </a>
            {' · '}
            API reference: <Link className={LINK_CLASS} href="/docs/api">uvai.io/docs/api</Link>
            {' · '}
            Use case:{' '}
            <Link className={LINK_CLASS} href="/youtube-to-agent-tasks">
              YouTube to agent tasks
            </Link>
            .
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
