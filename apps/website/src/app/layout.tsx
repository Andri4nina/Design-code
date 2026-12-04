import type { Metadata, Viewport } from "next";
import { Geist_Mono, Manrope, Unbounded } from "next/font/google";
import { isProduction, site } from "@/lib/site";
import { MotionProvider } from "@/components/motion";
import { themeScript } from "@/components/theme-toggle";
import "./globals.css";

// Unbounded : titres et marque. Manrope : texte courant. Geist Mono : fragments de code.
const unbounded = Unbounded({
  variable: "--font-unbounded",
  subsets: ["latin", "latin-ext"],
});

const manrope = Manrope({
  variable: "--font-manrope",
  subsets: ["latin", "latin-ext"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  metadataBase: new URL(site.url),
  title: {
    default: `${site.name} — ${site.tagline}`,
    template: `%s · ${site.name}`,
  },
  description: site.description,
  applicationName: site.name,
  keywords: [...site.keywords],
  authors: [{ name: "Andri4nina", url: "https://github.com/Andri4nina" }],
  creator: "Andri4nina",
  alternates: { canonical: "/" },
  openGraph: {
    type: "website",
    locale: site.locale,
    url: "/",
    siteName: site.name,
    title: `${site.name} — ${site.tagline}`,
    description: site.description,
  },
  twitter: {
    card: "summary_large_image",
    title: `${site.name} — ${site.tagline}`,
    description: site.description,
  },
  robots: isProduction
    ? { index: true, follow: true }
    : { index: false, follow: false },
  // Balise meta de vérification Google Search Console (optionnelle).
  // Alternative : déposer le fichier googleXXXX.html dans /public.
  verification: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION
    ? { google: process.env.NEXT_PUBLIC_GOOGLE_SITE_VERIFICATION }
    : undefined,
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: dark)", color: "#07080a" },
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
  ],
  colorScheme: "dark light",
};

/**
 * Mode clair : les tokens de couleur (globals.css, mode sombre par défaut) sont redéfinis sur
 * <html data-theme="light">. Tout le site utilise ces tokens, aucun composant n'a de variante.
 * Vert et orange plus foncés en clair pour garder un contraste lisible sur fond blanc.
 */
const lightTokens = [
  "[color-scheme:dark] data-[theme=light]:[color-scheme:light]",
  "data-[theme=light]:[--color-ink-950:#ffffff]",
  "data-[theme=light]:[--color-ink-900:#f4f5f7]",
  "data-[theme=light]:[--color-ink-800:#e4e7ec]",
  "data-[theme=light]:[--color-ink-700:#cfd4dc]",
  "data-[theme=light]:[--color-ink-500:#6a7180]",
  "data-[theme=light]:[--color-ink-300:#454c59]",
  "data-[theme=light]:[--color-ink-100:#0d0f12]",
  "data-[theme=light]:[--color-signal-300:#06603a]",
  "data-[theme=light]:[--color-signal-400:#087a45]",
  "data-[theme=light]:[--color-signal-500:#0b9354]",
  "data-[theme=light]:[--color-flare-400:#c2410c]",
].join(" ");

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang={site.lang}
      data-theme="dark"
      // Le script ci-dessous change data-theme avant l'hydratation.
      suppressHydrationWarning
      className={`${unbounded.variable} ${manrope.variable} ${geistMono.variable} ${lightTokens} h-full antialiased`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body className="flex min-h-full flex-col bg-ink-950 font-sans text-ink-100 selection:bg-signal-400/30">
        <MotionProvider>{children}</MotionProvider>
      </body>
    </html>
  );
}
