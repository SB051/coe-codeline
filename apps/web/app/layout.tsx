import type { Metadata, Viewport } from 'next';
import { Noto_Serif_Thai, IBM_Plex_Sans_Thai, IBM_Plex_Mono } from 'next/font/google';
import './globals.css';

const serif = Noto_Serif_Thai({ subsets: ['thai', 'latin'], weight: ['300', '500', '700'], variable: '--font-serif' });
const sans = IBM_Plex_Sans_Thai({ subsets: ['thai', 'latin'], weight: ['300', '400', '500', '600'], variable: '--font-sans' });
const mono = IBM_Plex_Mono({ subsets: ['latin'], weight: ['400', '500'], variable: '--font-mono' });

export const metadata: Metadata = {
  title: 'CoE Codeline — สายรหัสวิศวะคอม',
  description: 'คำใบ้สายรหัส วิศวกรรมคอมพิวเตอร์',
};
export const viewport: Viewport = { themeColor: '#000000' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="th" className={`${serif.variable} ${sans.variable} ${mono.variable}`}>
      <body>{children}</body>
    </html>
  );
}
