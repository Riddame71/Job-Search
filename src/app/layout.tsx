import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'Global Job Search',
  description: 'Personal global job discovery engine — aggregates vacancies from public job APIs, ATS boards and feeds.',
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f3f2ef' },
    { media: '(prefers-color-scheme: dark)', color: '#0d1117' },
  ],
};

/** Applies the saved theme before first paint (no flash). Mirrors Settings.theme in localStorage. */
const themeScript = `(function(){try{var s=JSON.parse(localStorage.getItem('gjs:settings')||'{}');var t=s.theme||'system';var d=t==='dark'||(t==='system'&&window.matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);if(s.density==='compact')document.documentElement.dataset.density='compact';}catch(e){}})();`;

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning className="h-full">
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="h-full overflow-hidden">{children}</body>
    </html>
  );
}
