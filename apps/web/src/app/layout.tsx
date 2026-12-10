import type { Metadata } from 'next';
import './globals.css';
import { Providers } from '@/components/Providers';
import { Analytics } from '@vercel/analytics/next';

export const metadata: Metadata = {
  title: 'Forkmorrow - The architecture of alternate realities',
  description:
    'If you changed one Solana transaction, what would happen next? Explore counterfactual timelines, downstream consequences, and multi-wallet histories.',
};

const PRE_PAINT_THEME_SCRIPT = `
(function() {
  try {
    var pref = localStorage.getItem('forkmorrow.theme');
    var eff = 'dark';
    if (pref === 'light') eff = 'light';
    else if (pref === 'system') {
      eff = window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
    }
    var root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(eff);
    root.setAttribute('data-theme', eff);
    root.style.colorScheme = eff;
  } catch (e) {}
})();
`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: PRE_PAINT_THEME_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          rel="stylesheet"
          href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700;800&family=IBM+Plex+Mono:wght@400;500;600;700&family=Instrument+Serif:ital@0;1&display=swap"
        />
      </head>
      <body className="min-h-screen bg-fm-page text-fm-ink font-sans antialiased">
        <Providers>{children}</Providers>
        <Analytics />
      </body>
    </html>
  );
}
