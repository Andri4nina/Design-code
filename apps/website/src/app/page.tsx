import Link from "next/link";
import { Suspense } from "react";
import { DownloadGrid, ReleaseLine } from "@/components/downloads";
import { HoverArrow, HoverBar, Item, MaskLine, PressLink, Reveal, ResizingSelection, Stagger } from "@/components/motion";
import { JsonLd, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { latestRelease } from "@/lib/releases";
import { site } from "@/lib/site";

/** Modules : `beta` = présent dans la version téléchargeable, sinon prévu. */
const modules = [
  { code: "01", name: "Visual Preview", beta: true, text: "Détection du framework (Vite, Next.js) et de la commande de démarrage. Le preview se lance dans l'IDE." },
  { code: "02", name: "Visual Editor", beta: true, text: "Sélectionner un élément dans le preview et modifier ses classes Tailwind : chaque changement devient un diff du vrai code source." },
  { code: "03", name: "AI Workspace", beta: false, text: "Un agent qui comprend le projet, multi-fournisseurs, sous votre contrôle et avec validation des modifications." },
  { code: "04", name: "Task Manager", beta: true, text: "Tableau Kanban. Start Task relie la tâche aux fichiers et crée sa branche Git." },
  { code: "05", name: "Code Quality", beta: false, text: "Analyse locale immédiate et résultats SonarQube : bugs, vulnérabilités, dette, Quality Gates." },
  { code: "06", name: "Testing", beta: true, text: "Vitest, Jest, bun test, cargo test : résultats par fichier et ligne en cause cliquable." },
  { code: "07", name: "AutoDevOps", beta: false, text: "Pipelines CI/CD construits visuellement, synchronisés avec le YAML réel, validés avant écriture." },
  { code: "08", name: "Extensions", beta: true, text: "Un véritable Extension Host (serveur VSCodium) : extensions Open VSX et fichiers .vsix." },
  { code: "09", name: "Source Control", beta: true, text: "Git intégré : fichiers modifiés, index, diff côte à côte, commit et historique, branche dans la barre d'état." },
];

const flow = [
  "Start Task",
  "Fichiers ouverts",
  "Contexte IA",
  "Preview",
  "Analyse",
  "Tests",
  "Commit",
  "Pipeline",
  "Revue",
];

const jsonLd = [
  {
    "@context": "https://schema.org",
    "@type": "WebSite",
    name: site.name,
    url: site.url,
    inLanguage: "fr-FR",
    description: site.description,
  },
  {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: site.name,
    description: site.description,
    url: site.url,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Windows, macOS, Linux",
    license: "https://opensource.org/licenses/MIT",
    codeRepository: site.repository,
    downloadUrl: `${site.url}/telecharger`,
    offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
  },
];

export default function Home() {
  return (
    <>
      <JsonLd data={jsonLd} />
      <SiteHeader />

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-ink-800">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,var(--color-ink-800)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-ink-800)_1px,transparent_1px)] bg-size-[48px_48px] mask-[radial-gradient(ellipse_at_center,black_20%,transparent_75%)]"
          />
          <div className="relative mx-auto grid max-w-6xl gap-16 px-6 pb-24 pt-28 lg:grid-cols-[1.1fr_0.9fr] lg:items-end">
            <Stagger onLoad stagger={0.12} delay={0.15}>
              <Item as="p" className="mb-6 inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900 px-3 py-1 font-mono text-xs text-ink-300">
                <span className="size-1.5 motion-safe:animate-pulse rounded-full bg-flare-400" aria-hidden />
                Bêta publique — Windows, macOS, Linux
              </Item>
              <h1 className="font-display text-5xl font-semibold leading-[1.05] tracking-tight text-balance sm:text-6xl xl:text-7xl">
                <MaskLine delay={0.25}>Code beyond</MaskLine>
                <MaskLine delay={0.4} className="text-signal-400">
                  boundaries.
                </MaskLine>
              </h1>
              <Item as="p" className="mt-8 max-w-xl text-lg leading-relaxed text-ink-300 text-pretty">
                {site.description}
              </Item>
              <Item className="mt-10 flex flex-wrap gap-3">
                <PressLink
                  href="/telecharger"
                  className="group inline-flex items-center gap-2 rounded-md bg-signal-400 px-5 py-2.5 text-sm font-medium text-ink-950 transition-colors hover:bg-signal-300"
                >
                  Télécharger la bêta
                  <HoverArrow />
                </PressLink>
                <PressLink
                  href={site.repository}
                  className="rounded-md border border-ink-700 px-5 py-2.5 text-sm text-ink-100 transition-colors hover:border-ink-500"
                >
                  Code source sur GitHub
                </PressLink>
                <PressLink
                  href="#modules"
                  className="rounded-md border border-ink-700 px-5 py-2.5 text-sm text-ink-100 transition-colors hover:border-ink-500"
                >
                  Découvrir les modules
                </PressLink>
              </Item>
            </Stagger>

            {/* Schéma spatial : un espace de travail, plusieurs surfaces */}
            <Stagger hidden onLoad delay={0.5} stagger={0.12} className="grid grid-cols-6 grid-rows-5 gap-2 font-mono text-[11px] text-ink-500">
              <Item from="scale" lift={4} className="col-span-4 row-span-3 rounded-lg border border-ink-700 bg-ink-900 p-3 transition-colors hover:border-signal-500/60">
                <span className="text-signal-400">preview</span> · localhost:5173
                <div className="mt-3 grid gap-2">
                  <div className="h-3 w-2/3 rounded-sm bg-ink-700" />
                  <ResizingSelection className="h-16 rounded-sm border border-dashed border-signal-500 bg-signal-500/5" />
                  <div className="h-3 w-1/2 rounded-sm bg-ink-700" />
                </div>
              </Item>
              <Item from="scale" lift={4} className="col-span-2 row-span-3 rounded-lg border border-ink-700 bg-ink-900 p-3 transition-colors hover:border-signal-500/60">
                tasks
                <div className="mt-3 grid gap-1.5">
                  <div className="h-5 rounded-sm bg-ink-800" />
                  <div className="h-5 rounded-sm border-l-2 border-flare-400 bg-ink-800" />
                  <div className="h-5 rounded-sm bg-ink-800" />
                </div>
              </Item>
              <Item from="scale" lift={4} className="col-span-3 row-span-2 rounded-lg border border-ink-700 bg-ink-900 p-3 transition-colors hover:border-signal-500/60">
                diff
                <div className="mt-2 text-signal-400">+ gap-6</div>
                <div className="text-flare-400">- gap-4</div>
              </Item>
              <Item from="scale" lift={4} className="col-span-3 row-span-2 rounded-lg border border-ink-700 bg-ink-900 p-3 transition-colors hover:border-signal-500/60">
                quality gate
                <div className="mt-2 text-ink-300">en attente d&apos;analyse</div>
              </Item>
            </Stagger>
          </div>
        </section>

        {/* Modules */}
        <section id="modules" className="mx-auto max-w-6xl scroll-mt-14 px-6 py-24">
          <Reveal>
            <h2 className="font-display text-xs tracking-[0.25em] text-signal-400">MODULES</h2>
            <p className="mt-4 max-w-2xl font-display text-3xl font-semibold tracking-tight text-balance">
              Concevoir, coder, tester, analyser et déployer sans changer d&apos;application.
            </p>
          </Reveal>
          <Stagger
            as="ul"
            stagger={0.07}
            className="mt-14 grid gap-px overflow-hidden rounded-xl border border-ink-800 bg-ink-800 sm:grid-cols-2 lg:grid-cols-4"
          >
            {modules.map((m) => (
              <Item as="li" key={m.code} className="group bg-ink-950 p-6 transition-colors duration-300 hover:bg-ink-900">
                <span className="flex items-center justify-between font-mono text-xs text-ink-500 transition-colors group-hover:text-signal-400">
                  {m.code}
                  <span
                    className={`rounded border px-1.5 py-0.5 text-[10px] ${m.beta ? "border-signal-400/40 text-signal-400" : "border-ink-700 text-ink-500"}`}
                  >
                    {m.beta ? "dans la bêta" : "à venir"}
                  </span>
                </span>
                <h3 className="mt-4 font-display text-sm font-medium text-ink-100">{m.name}</h3>
                <HoverBar className="mt-3 w-10" />
                <p className="mt-3 text-sm leading-relaxed text-ink-300">{m.text}</p>
              </Item>
            ))}
          </Stagger>
        </section>

        {/* Workflow */}
        <section id="workflow" className="scroll-mt-14 border-y border-ink-800 bg-ink-900">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <Reveal>
              <h2 className="font-display text-xs tracking-[0.25em] text-signal-400">WORKFLOW</h2>
              <p className="mt-4 max-w-2xl font-display text-3xl font-semibold tracking-tight text-balance">
                Une tâche, une traçabilité complète.
              </p>
            </Reveal>
            <Stagger as="ol" stagger={0.06} className="mt-12 flex flex-wrap items-center gap-2 font-mono text-sm">
              {flow.map((step, i) => (
                <Item as="li" from="left" lift={3} key={step} className="flex items-center gap-2">
                  <span className="rounded-md border border-ink-700 bg-ink-950 px-3 py-2 text-ink-100 transition-colors hover:border-signal-500/60 hover:text-signal-300">
                    <span className="mr-2 text-ink-500">{String(i + 1).padStart(2, "0")}</span>
                    {step}
                  </span>
                  {i < flow.length - 1 && <span className="text-ink-500" aria-hidden>→</span>}
                </Item>
              ))}
            </Stagger>
          </div>
        </section>

        {/* Téléchargement : uniquement les fichiers réellement publiés sur GitHub Releases */}
        <section id="download" className="mx-auto max-w-6xl scroll-mt-14 px-6 py-24">
          <Reveal>
            <h2 className="font-display text-xs tracking-[0.25em] text-signal-400">TÉLÉCHARGEMENT</h2>
            <p className="mt-4 max-w-2xl font-display text-3xl font-semibold tracking-tight">Testez la bêta sur votre système.</p>
          </Reveal>
          <div className="mt-6 space-y-8">
            <Suspense fallback={<p className="text-ink-500">Recherche de la dernière version…</p>}>
              <LatestDownloads />
            </Suspense>
            <Link href="/telecharger" className="group inline-flex items-center gap-2 text-sm text-signal-400 hover:text-signal-300">
              Instructions d&apos;installation et contenu de la bêta <HoverArrow />
            </Link>
          </div>
        </section>
      </main>

      <SiteFooter />
    </>
  );
}

async function LatestDownloads() {
  const release = await latestRelease();
  return (
    <>
      <ReleaseLine release={release} />
      <DownloadGrid release={release} />
    </>
  );
}
