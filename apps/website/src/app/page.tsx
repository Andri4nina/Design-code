import Link from "next/link";
import { site } from "@/lib/site";

const modules = [
  { code: "01", name: "Visual Preview", text: "Détection du langage, du framework et de la commande de démarrage. Le preview se lance seul." },
  { code: "02", name: "Visual Editor", text: "Sélectionner, déplacer, redimensionner dans le preview — chaque changement devient un diff du vrai code source." },
  { code: "03", name: "AI Workspace", text: "Un agent qui comprend le projet, multi-fournisseurs, sous votre contrôle et avec validation des modifications." },
  { code: "04", name: "Task Manager", text: "Kanban, liste, calendrier, timeline. Start Task relie la tâche aux fichiers, à la branche et aux tests." },
  { code: "05", name: "Code Quality", text: "Analyse locale immédiate et résultats SonarQube : bugs, vulnérabilités, dette, Quality Gates." },
  { code: "06", name: "Testing", text: "Vitest, Jest, Pytest, Cargo Test, JUnit… exécution, couverture et stack traces cliquables." },
  { code: "07", name: "AutoDevOps", text: "Pipelines CI/CD construits visuellement, synchronisés avec le YAML réel, validés avant écriture." },
  { code: "08", name: "Extensions", text: "Objectif : compatibilité avec l'écosystème d'extensions VS Code via un véritable Extension Host." },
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

const jsonLd = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: site.name,
  description: site.description,
  url: site.url,
  applicationCategory: "DeveloperApplication",
  operatingSystem: "Windows, macOS, Linux",
  license: "https://opensource.org/licenses/MIT",
  codeRepository: site.repository,
};

export default function Home() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, "\\u003c") }}
      />

      <header className="sticky top-0 z-20 border-b border-ink-800 bg-ink-950/80 backdrop-blur">
        <nav className="mx-auto flex h-14 max-w-6xl items-center justify-between px-6">
          <Link href="/" className="flex items-center gap-2.5 font-mono text-sm tracking-[0.2em] text-ink-100">
            <span className="size-2.5 bg-signal-400" aria-hidden />
            DESIGN CODE
          </Link>
          <div className="flex items-center gap-6 text-sm text-ink-300">
            <a href="#modules" className="hidden transition-colors hover:text-ink-100 sm:inline">Modules</a>
            <a href="#workflow" className="hidden transition-colors hover:text-ink-100 sm:inline">Workflow</a>
            <a href="#download" className="hidden transition-colors hover:text-ink-100 sm:inline">Téléchargement</a>
            <a
              href={site.repository}
              className="rounded-md border border-ink-700 px-3 py-1.5 text-ink-100 transition-colors hover:border-signal-400 hover:text-signal-300"
            >
              GitHub
            </a>
          </div>
        </nav>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="relative overflow-hidden border-b border-ink-800">
          <div
            aria-hidden
            className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,var(--color-ink-800)_1px,transparent_1px),linear-gradient(to_bottom,var(--color-ink-800)_1px,transparent_1px)] bg-size-[48px_48px] mask-[radial-gradient(ellipse_at_center,black_20%,transparent_75%)]"
          />
          <div className="relative mx-auto grid max-w-6xl gap-16 px-6 pb-24 pt-28 lg:grid-cols-[1.1fr_0.9fr] lg:items-end">
            <div>
              <p className="mb-6 inline-flex items-center gap-2 rounded-full border border-ink-700 bg-ink-900 px-3 py-1 font-mono text-xs text-ink-300">
                <span className="size-1.5 animate-pulse rounded-full bg-flare-400" aria-hidden />
                En développement — version 0
              </p>
              <h1 className="text-5xl font-semibold leading-[1.02] tracking-tight text-balance sm:text-7xl">
                Code beyond
                <br />
                <span className="text-signal-400">boundaries.</span>
              </h1>
              <p className="mt-8 max-w-xl text-lg leading-relaxed text-ink-300 text-pretty">
                {site.description}
              </p>
              <div className="mt-10 flex flex-wrap gap-3">
                <a
                  href={site.repository}
                  className="rounded-md bg-signal-400 px-5 py-2.5 text-sm font-medium text-ink-950 transition-colors hover:bg-signal-300"
                >
                  Suivre le projet sur GitHub
                </a>
                <a
                  href="#modules"
                  className="rounded-md border border-ink-700 px-5 py-2.5 text-sm text-ink-100 transition-colors hover:border-ink-500"
                >
                  Découvrir les modules
                </a>
              </div>
            </div>

            {/* Schéma spatial : un espace de travail, plusieurs surfaces */}
            <div aria-hidden className="grid grid-cols-6 grid-rows-5 gap-2 font-mono text-[11px] text-ink-500">
              <div className="col-span-4 row-span-3 rounded-lg border border-ink-700 bg-ink-900 p-3">
                <span className="text-signal-400">preview</span> · localhost:5173
                <div className="mt-3 grid gap-2">
                  <div className="h-3 w-2/3 rounded-sm bg-ink-700" />
                  <div className="h-16 rounded-sm border border-dashed border-signal-500 bg-signal-500/5" />
                  <div className="h-3 w-1/2 rounded-sm bg-ink-700" />
                </div>
              </div>
              <div className="col-span-2 row-span-3 rounded-lg border border-ink-700 bg-ink-900 p-3">
                tasks
                <div className="mt-3 grid gap-1.5">
                  <div className="h-5 rounded-sm bg-ink-800" />
                  <div className="h-5 rounded-sm border-l-2 border-flare-400 bg-ink-800" />
                  <div className="h-5 rounded-sm bg-ink-800" />
                </div>
              </div>
              <div className="col-span-3 row-span-2 rounded-lg border border-ink-700 bg-ink-900 p-3">
                diff
                <div className="mt-2 text-signal-400">+ gap-6</div>
                <div className="text-flare-400">- gap-4</div>
              </div>
              <div className="col-span-3 row-span-2 rounded-lg border border-ink-700 bg-ink-900 p-3">
                quality gate
                <div className="mt-2 text-ink-300">en attente d&apos;analyse</div>
              </div>
            </div>
          </div>
        </section>

        {/* Modules */}
        <section id="modules" className="mx-auto max-w-6xl scroll-mt-14 px-6 py-24">
          <h2 className="font-mono text-xs tracking-[0.25em] text-signal-400">MODULES</h2>
          <p className="mt-4 max-w-2xl text-3xl font-semibold tracking-tight text-balance">
            Concevoir, coder, tester, analyser et déployer sans changer d&apos;application.
          </p>
          <ul className="mt-14 grid gap-px overflow-hidden rounded-xl border border-ink-800 bg-ink-800 sm:grid-cols-2 lg:grid-cols-4">
            {modules.map((m) => (
              <li key={m.code} className="bg-ink-950 p-6 transition-colors hover:bg-ink-900">
                <span className="font-mono text-xs text-ink-500">{m.code}</span>
                <h3 className="mt-4 font-medium text-ink-100">{m.name}</h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-300">{m.text}</p>
              </li>
            ))}
          </ul>
        </section>

        {/* Workflow */}
        <section id="workflow" className="scroll-mt-14 border-y border-ink-800 bg-ink-900">
          <div className="mx-auto max-w-6xl px-6 py-24">
            <h2 className="font-mono text-xs tracking-[0.25em] text-signal-400">WORKFLOW</h2>
            <p className="mt-4 max-w-2xl text-3xl font-semibold tracking-tight text-balance">
              Une tâche, une traçabilité complète.
            </p>
            <ol className="mt-12 flex flex-wrap items-center gap-2 font-mono text-sm">
              {flow.map((step, i) => (
                <li key={step} className="flex items-center gap-2">
                  <span className="rounded-md border border-ink-700 bg-ink-950 px-3 py-2 text-ink-100">
                    <span className="mr-2 text-ink-500">{String(i + 1).padStart(2, "0")}</span>
                    {step}
                  </span>
                  {i < flow.length - 1 && <span className="text-ink-500" aria-hidden>→</span>}
                </li>
              ))}
            </ol>
          </div>
        </section>

        {/* Téléchargement — aucun lien tant qu'aucun binaire n'est publié */}
        <section id="download" className="mx-auto max-w-6xl scroll-mt-14 px-6 py-24">
          <h2 className="font-mono text-xs tracking-[0.25em] text-signal-400">TÉLÉCHARGEMENT</h2>
          <p className="mt-4 max-w-2xl text-3xl font-semibold tracking-tight">
            Aucune version publiée pour l&apos;instant.
          </p>
          <p className="mt-4 max-w-2xl text-ink-300">
            Les installateurs apparaîtront ici dès qu&apos;une première version sera publiée sur GitHub Releases.
          </p>
          <ul className="mt-10 grid gap-4 sm:grid-cols-3">
            {[
              { os: "Windows", formats: ".exe · x64 · ARM64" },
              { os: "macOS", formats: ".dmg · Apple Silicon · Intel" },
              { os: "Linux", formats: "AppImage · .deb · .rpm" },
            ].map((p) => (
              <li key={p.os} className="rounded-xl border border-ink-800 p-6">
                <h3 className="font-medium">{p.os}</h3>
                <p className="mt-1 font-mono text-xs text-ink-500">{p.formats}</p>
                <p className="mt-6 text-sm text-ink-300">Bientôt disponible</p>
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="border-t border-ink-800">
        <div className="mx-auto flex max-w-6xl flex-col gap-4 px-6 py-10 text-sm text-ink-500 sm:flex-row sm:items-center sm:justify-between">
          <p>
            <span className="font-mono tracking-[0.2em] text-ink-300">DESIGN CODE</span> — {site.tagline}
          </p>
          <p>
            Licence MIT ·{" "}
            <a href={site.repository} className="transition-colors hover:text-ink-100">
              GitHub
            </a>
          </p>
        </div>
      </footer>
    </>
  );
}
