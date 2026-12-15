import type { Metadata, Viewport } from 'next';
import { Analytics } from '@vercel/analytics/next';
import { SpeedInsights } from '@vercel/speed-insights/next';
import localFont from 'next/font/local';
import './globals.css';
import '@/styles/openai-template.css';
import '@/styles/video-workspace.css';
import { StructuredData } from '@/components/StructuredData';
import { AuthSessionProvider } from '@/components/AuthSessionProvider';

const inter = localFont({
  src: './fonts/InterVariable.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  variable: '--font-body',
});

const jetBrainsMono = localFont({
  src: './fonts/JetBrainsMono.ttf',
  weight: '100 800',
  style: 'normal',
  display: 'swap',
  variable: '--font-mono',
});

export const metadata: Metadata = {
  title: {
    default: 'UVAI — Video to Workflow',
    template: '%s | UVAI',
  },
  description:
    'Turn video transcripts and visual evidence into app blueprints, agent workflows, and launch plans. Review the source, create your workspace, and approve each next step.',
  keywords: ['video to software', 'AI video analysis', 'video to code', 'agentic video', 'code generation', 'video API', 'UVAI'],
  authors: [{ name: 'UVAI' }],
  creator: 'UVAI',
  publisher: 'UVAI',
  metadataBase: new URL('https://uvai.io'),
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: 'https://uvai.io',
    siteName: 'UVAI',
    title: 'UVAI — Video to Workflow',
    description:
      'Turn video transcripts and visual evidence into app blueprints, agent workflows, and launch plans. Review the source, create your workspace, and approve each next step.',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'UVAI — Video to Workflow',
    description:
      'Turn video transcripts and visual evidence into app blueprints, agent workflows, and launch plans. Review the source, create your workspace, and approve each next step.',
    creator: '@groupthinking',
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  icons: {
    icon: [
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
  },
  manifest: '/manifest.json',
};

export const viewport: Viewport = {
  themeColor: '#ffffff',
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
};

const shouldLoadAnalytics = process.env.VERCEL === '1';

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" data-theme="light" className="bg-background">
      <head>
        <link rel="preconnect" href="https://img.youtube.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://i.ytimg.com" crossOrigin="anonymous" />
      </head>
      <body
        className={`${inter.variable} ${jetBrainsMono.variable} min-h-screen font-sans antialiased`}
        style={{ background: 'var(--uvai-bg)', color: 'var(--uvai-ink)' }}
      >
        {/* Main content */}
        <div className="relative z-10">
          {/* Keep JSON-LD away from preview scripts injected into the head. */}
          <StructuredData />
          <AuthSessionProvider>{children}</AuthSessionProvider>
        </div>
        {shouldLoadAnalytics && <Analytics />}
        {shouldLoadAnalytics && <SpeedInsights />}
      </body>
    </html>
  );
}
