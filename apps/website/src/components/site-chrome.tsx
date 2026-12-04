import Link from "next/link";
import { PressLink, SlideDownHeader } from "@/components/motion";
import { LogoMark } from "@/components/logo-mark";
import { ThemeToggle } from "@/components/theme-toggle";
import { site } from "@/lib/site";

/** En-tête commun à toutes les pages. */
export function SiteHeader() {
  return (
    <SlideDownHeader className="sticky top-0 z-20 border-b border-ink-800 bg-ink-950/80 backdrop-blur">
      <nav aria-label="Navigation principale" className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
        <Link href="/" className="group flex items-center gap-2.5 font-display text-sm tracking-[0.2em] text-ink-100">
          <LogoMark className="size-6 transition-transform duration-500 ease-out group-hover:-rotate-6 group-hover:scale-110" />
          DESIGN CODE
        </Link>
        <div className="flex items-center gap-6 text-sm text-ink-300">
          <Link href="/#modules" className="hidden transition-colors hover:text-ink-100 sm:inline">
            Modules
          </Link>
          <Link href="/#workflow" className="hidden transition-colors hover:text-ink-100 sm:inline">
            Workflow
          </Link>
          <Link href="/telecharger" className="transition-colors hover:text-ink-100">
            Télécharger
          </Link>
          <PressLink
            href={site.repository}
            className="rounded-md border border-ink-700 px-3 py-1.5 text-ink-100 transition-colors hover:border-signal-400 hover:text-signal-300"
          >
            GitHub
          </PressLink>
          <ThemeToggle />
        </div>
      </nav>
    </SlideDownHeader>
  );
}

/** Pied de page commun. */
export function SiteFooter() {
  return (
    <footer className="border-t border-ink-800">
      <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-10 text-sm text-ink-500 sm:flex-row sm:items-center sm:justify-between">
        <p className="flex items-center gap-2">
          <LogoMark className="size-5" />
          <span className="font-display tracking-[0.2em] text-ink-300">DESIGN CODE</span> — {site.tagline}
        </p>
        <nav aria-label="Liens du pied de page" className="flex gap-4">
          <Link href="/telecharger" className="transition-colors hover:text-ink-100">
            Télécharger
          </Link>
          <a href={`${site.repository}/releases`} className="transition-colors hover:text-ink-100">
            Versions
          </a>
          <a href={site.repository} className="transition-colors hover:text-ink-100">
            GitHub
          </a>
          <span>Licence MIT</span>
        </nav>
      </div>
    </footer>
  );
}

/** Données structurées JSON-LD (échappées pour être sûres dans une balise script). */
export function JsonLd({ data }: { data: object }) {
  return (
    <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data).replace(/</g, "\\u003c") }} />
  );
}
