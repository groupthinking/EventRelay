import type { Metadata } from 'next';
import VideoLibrary from '@/components/home/VideoLibrary';

export const metadata: Metadata = {
  title: 'UVAI — From video to your next creation',
  description:
    'Discover videos and review transcripts and visual evidence to create app blueprints, agent instructions, workflows, and launch plans. Source quality varies.',
  alternates: { canonical: '/' },
};

export default function HomePage() {
  return <VideoLibrary />;
}
