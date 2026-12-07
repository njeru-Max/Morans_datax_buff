
import { Analytics } from '@vercel/analytics/next'
import type { Metadata, Viewport } from 'next'
import { ThemeProvider } from '@/components/theme-provider'
import './globals.css'


export const metadata: Metadata = {
  title: {
    default: 'DataX | MORANS — Nelsen Savannah',
    template: '%s | DataX–MORANS',
  },
  description:
    'DataX and MORANS by Nelsen Savannah — education analytics, data management, and hackathon administration.',
  applicationName: 'DataX | MORANS — Nelsen Savannah',

  icons: {
    icon: [
      {
        url: '/icon-light-32x32-transparent.png',
        type: 'image/png',
        sizes: '32x32',
        media: '(prefers-color-scheme: light)',
      },
      {
        url: '/icon-dark-32x32-transparent.png',
        type: 'image/png',
        sizes: '32x32',
        media: '(prefers-color-scheme: dark)',
      },
      {
        url: '/icon-192-transparent.png',
        type: 'image/png',
        sizes: '192x192',
      },
      {
        url: '/icon-512-transparent.png',
        type: 'image/png',
        sizes: '512x512',
      },
    ],
    apple: [
      {
        url: '/apple-icon-transparent.png',
        sizes: '180x180',
        type: 'image/png',
      },
    ],
  },

}


export const viewport: Viewport = {
  colorScheme: 'light dark',
  themeColor: '#650d24',
}

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className="antialiased">
        <ThemeProvider
          attribute="class"
          defaultTheme="light"
          enableSystem={false}
          storageKey="nelsen-savannah-theme"
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
        {process.env.NODE_ENV === 'production' && <Analytics />}
      </body>
    </html>
  )
}
