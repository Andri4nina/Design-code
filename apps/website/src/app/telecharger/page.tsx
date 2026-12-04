import type { Metadata } from "next";
import { Suspense } from "react";
import { HoverBar, Item, MaskLine, Reveal, Stagger } from "@/components/motion";
import { DownloadGrid, ReleaseLine } from "@/components/downloads";
import { JsonLd, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { latestRelease } from "@/lib/releases";
import { site } from "@/lib/site";

const title = "Télécharger la bêta pour Windows, macOS et Linux";
const description =
  "Téléchargez la version bêta gratuite de Design Code, l'IDE qui réunit éditeur de code, aperçu web, éditeur visuel Tailwind, tâches et tests. Installeurs Windows (.exe), macOS (.dmg) et Linux (AppImage, .deb, .rpm).";

export const metadata: Metadata = {
  title,
  description,
  alternates: { canonical: "/telecharger" },
  openGraph: { url: "/telecharger", title: `${title} · ${site.name}`, description },
  twitter: { title: `${title} · ${site.name}`, description },
};

const install = [
  {
    os: "Windows",
    steps: [
      "Téléchargez l'installeur .exe et lancez-le (installation pour l'utilisateur courant, sans droits administrateur).",
      "L'application n'est pas encore signée : Windows SmartScreen affiche « Windows a protégé votre ordinateur ». Cliquez sur « Informations complémentaires » puis « Exécuter quand même ».",
    ],
  },
  {
    os: "macOS",
    steps: [
      "Choisissez le .dmg Apple Silicon (M1 et suivants) ou Intel, ouvrez-le et glissez Design Code dans Applications.",
      "L'application n'est pas notarisée par Apple : macOS peut la déclarer « endommagée ». Dans le Terminal, lancez une fois : xattr -dr com.apple.quarantine \"/Applications/Design Code.app\"",
    ],
  },
  {
    os: "Linux",
    steps: [
      "AppImage : rendez le fichier exécutable (chmod +x) puis lancez-le. Paquets : sudo apt install ./fichier.deb ou sudo dnf install ./fichier.rpm.",
      "WebKitGTK 4.1 est nécessaire (présent sur Ubuntu 22.04+, Debian 12+, Fedora 38+).",
    ],
  },
];

const status = [
  { name: "Éditeur de code", text: "Monaco, recherche, terminal intégré, extensions Open VSX (.vsix accepté).", ready: true },
  { name: "Aperçu web", text: "Détection Vite et Next.js, lancement du serveur de développement, page intégrée.", ready: true },
  { name: "Éditeur visuel", text: "Projets Vite + React + Tailwind : sélection dans l'aperçu, modification des classes, diff validé avant écriture.", ready: true },
  { name: "Tâches", text: "Tableau Kanban relié aux fichiers et aux branches Git (Start Task).", ready: true },
  { name: "Tests", text: "Vitest, Jest, bun test, cargo test : résultats par fichier, ligne en cause cliquable.", ready: true },
  { name: "Git", text: "Fichiers modifiés, index, diff côte à côte, commit et historique (à partir de la 0.12).", ready: true },
  {
    name: "Agent IA",
    text: "Panneau de discussion (Ctrl+L) : lit le projet, propose des modifications et lance des commandes avec votre accord. Modèles gratuits sans clé (Pollinations, Ollama, LM Studio) ou vos clés API ; un modèle par tâche (à partir de la 0.15).",
    ready: true,
  },
  { name: "Prise en main", text: "Visite guidée de l'interface et page des nouveautés à chaque version.", ready: true },
  {
    name: "Mises à jour",
    text: "À partir de la 0.16 : l'application propose les nouvelles versions et vérifie la signature de l'installeur avant de l'installer.",
    ready: true,
  },
  {
    name: "Qualité du code",
    text: "ESLint, TypeScript et Clippy lancés dans le projet : problèmes par fichier, ligne en cause cliquable, correction avec l'IA (à partir de la 0.17).",
    ready: true,
  },
  {
    name: "CI/CD",
    text: "Exécutions GitHub Actions du dépôt, étapes en échec, relance, et workflow proposé pour le projet (à partir de la 0.17).",
    ready: true,
  },
];

export default function DownloadPage() {
  const jsonLd = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: site.name, item: site.url },
        { "@type": "ListItem", position: 2, name: "Télécharger", item: `${site.url}/telecharger` },
      ],
    },
  ];

  return (
    <>
      <JsonLd data={jsonLd} />
      <SiteHeader />
      <main className="flex-1">
        <section className="border-b border-ink-800">
          <div className="mx-auto max-w-6xl px-6 pb-16 pt-20">
            <h1 className="font-display text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              <MaskLine delay={0.1}>Télécharger</MaskLine>
              <MaskLine delay={0.22} className="text-signal-400">
                Design Code
              </MaskLine>
            </h1>
            <Stagger onLoad delay={0.4}>
              <Item as="p" className="mt-6 max-w-2xl text-lg leading-relaxed text-ink-300 text-pretty">
                Version bêta gratuite et open source (licence MIT), pour tester l&apos;IDE sur vos projets. Les installeurs ne
                sont pas encore signés : suivez les indications ci-dessous au premier lancement.
              </Item>
            </Stagger>
            <div className="mt-10 space-y-6">
              <Suspense fallback={<p className="text-ink-500">Recherche de la dernière version…</p>}>
                <Downloads />
              </Suspense>
            </div>
          </div>
        </section>

        <section aria-labelledby="installation" className="mx-auto max-w-6xl px-6 py-16">
          <Reveal>
            <h2 id="installation" className="font-display text-xs tracking-[0.25em] text-signal-400">
              INSTALLATION
            </h2>
          </Reveal>
          <Stagger stagger={0.1} className="mt-8 grid gap-6 md:grid-cols-3">
            {install.map((i) => (
              <Item
                key={i.os}
                lift={6}
                className="group rounded-xl border border-ink-800 p-6 transition-colors duration-300 hover:border-ink-700 hover:bg-ink-900"
              >
                <h3 className="font-display text-sm font-medium">{i.os}</h3>
                <HoverBar className="mt-3 w-8" />
                <ol className="mt-3 list-decimal space-y-2 pl-4 text-sm leading-relaxed text-ink-300">
                  {i.steps.map((s) => (
                    <li key={s} className="break-words">
                      {s}
                    </li>
                  ))}
                </ol>
              </Item>
            ))}
          </Stagger>
        </section>

        <section aria-labelledby="contenu" className="border-t border-ink-800 bg-ink-900">
          <div className="mx-auto max-w-6xl px-6 py-16">
            <Reveal>
              <h2 id="contenu" className="font-display text-xs tracking-[0.25em] text-signal-400">
                DANS LA BÊTA
              </h2>
            </Reveal>
            <Stagger
              as="ul"
              stagger={0.07}
              className="mt-8 grid gap-px overflow-hidden rounded-xl border border-ink-800 bg-ink-800 sm:grid-cols-2 lg:grid-cols-3"
            >
              {status.map((s) => (
                <Item as="li" key={s.name} className="group bg-ink-950 p-6 transition-colors duration-300 hover:bg-ink-900">
                  <p className="flex items-center gap-2 font-display text-sm font-medium">
                    <span className={`size-1.5 rounded-full ${s.ready ? "motion-safe:animate-pulse bg-signal-400" : "bg-ink-500"}`} aria-hidden />
                    {s.name}
                  </p>
                  <HoverBar className="mt-3 w-8" />
                  <p className="mt-3 text-sm leading-relaxed text-ink-300">{s.text}</p>
                </Item>
              ))}
            </Stagger>
            <p className="mt-8 max-w-2xl text-sm leading-relaxed text-ink-500">
              Pour l&apos;aperçu et les tests, Node.js (ou bun) et les dépendances du projet doivent être installés ; Git pour les
              branches des tâches. Un problème ? Ouvrez une issue sur{" "}
              <a href={`${site.repository}/issues`} className="text-ink-300 underline decoration-ink-700 underline-offset-4 hover:text-ink-100">
                GitHub
              </a>
              .
            </p>
          </div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}

async function Downloads() {
  const release = await latestRelease();
  return (
    <>
      <ReleaseLine release={release} />
      <DownloadGrid release={release} />
      {release && (
        <JsonLd
          data={{
            "@context": "https://schema.org",
            "@type": "SoftwareApplication",
            name: site.name,
            description: site.description,
            url: `${site.url}/telecharger`,
            applicationCategory: "DeveloperApplication",
            operatingSystem: "Windows 10, Windows 11, macOS 11+, Linux",
            softwareVersion: release.version,
            datePublished: release.publishedAt,
            downloadUrl: `${site.url}/telecharger`,
            releaseNotes: release.url,
            license: "https://opensource.org/licenses/MIT",
            offers: { "@type": "Offer", price: "0", priceCurrency: "EUR" },
          }}
        />
      )}
    </>
  );
}
