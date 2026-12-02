import { Suspense } from 'react'
import type { Metadata, Viewport } from 'next'
import { ThemeProvider } from 'next-themes'
import { TooltipProvider } from '@/components/ui/tooltip'
import { AppShell } from '@/components/shell/app-shell'
import './globals.css'


export const metadata: Metadata = {
  title: { default: 'CipherCtrl - Post-Quantum Cryptography Readiness', template: '%s | CipherCtrl' },
  description:
    'Review cryptographic inventory and post-quantum readiness.',
  icons: {
    icon: [
      { url: '/icon-light-32x32.png', media: '(prefers-color-scheme: light)' },
      { url: '/icon-dark-32x32.png', media: '(prefers-color-scheme: dark)' },
      { url: '/icon.svg', type: 'image/svg+xml' },
    ],
    apple: '/apple-icon.png',
  },
}

export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f7f9fc' },
    { media: '(prefers-color-scheme: dark)', color: '#0b1220' },
  ],
}

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="bg-background font-sans text-foreground antialiased">
        <ThemeProvider attribute="class" defaultTheme="light" enableSystem={false} disableTransitionOnChange>
          <TooltipProvider>
            <Suspense fallback={<p className="p-6" role="status">Loading session…</p>}><AppShell>{children}</AppShell></Suspense>
          </TooltipProvider>
        </ThemeProvider>
      </body>
    </html>
  )
}
