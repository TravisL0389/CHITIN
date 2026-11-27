import type { Metadata, Viewport } from 'next';
import { Barlow_Condensed, Plus_Jakarta_Sans, JetBrains_Mono } from 'next/font/google';
import './globals.css';

const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['600', '700'],
  variable: '--font-display',
  display: 'swap',
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-sans',
  display: 'swap',
});

const jetbrainsMono = JetBrains_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-mono',
  display: 'swap',
});

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#0B0D12',
};

export const metadata: Metadata = {
  title: 'CHITIN — Vector Arcade Shooter',
  description:
    'A modern, futuristic retro-inspired arcade shooter reimagining classic Centipede with precision vector graphics, synthesized audio, and multi-stage wave tactics.',
  openGraph: {
    title: 'CHITIN — Vector Arcade Shooter',
    description:
      'A modern, futuristic retro-inspired arcade shooter reimagining classic Centipede with precision vector graphics, synthesized audio, and multi-stage wave tactics.',
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'CHITIN — Vector Arcade Shooter',
    description:
      'A modern, futuristic retro-inspired arcade shooter reimagining classic Centipede with precision vector graphics, synthesized audio, and multi-stage wave tactics.',
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${barlowCondensed.variable} ${plusJakartaSans.variable} ${jetbrainsMono.variable}`}
    >
      <body
        suppressHydrationWarning
        className="h-[100dvh] w-full overflow-hidden bg-[#0B0D12] text-[#F4F6FB] font-sans antialiased selection:bg-[#22E58A]/25 selection:text-[#22E58A]"
      >
        {children}
      </body>
    </html>
  );
}
