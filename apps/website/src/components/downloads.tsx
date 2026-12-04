import { HoverArrow, HoverBar, Item, Reveal, Stagger } from "@/components/motion";
import { formatSize, platformName, releasesUrl, type Platform, type Release } from "@/lib/releases";

const platforms: { id: Platform; requirement: string }[] = [
  { id: "windows", requirement: "Windows 10 ou 11, 64 bits" },
  { id: "macos", requirement: "macOS 11 ou plus récent" },
  { id: "linux", requirement: "x64, WebKitGTK 4.1 (Ubuntu 22.04+, Fedora 38+…)" },
];

/**
 * Fichiers de la dernière release, par système. Une plateforme sans fichier publié l'indique
 * sans lien ; sans release, rien n'est proposé au téléchargement.
 */
export function DownloadGrid({ release }: { release: Release | null }) {
  return (
    <Stagger as="ul" stagger={0.1} className="grid gap-4 md:grid-cols-3">
      {platforms.map((p) => {
        const files = release?.downloads.filter((d) => d.platform === p.id) ?? [];
        return (
          <Item
            as="li"
            lift={6}
            key={p.id}
            className="group flex flex-col rounded-xl border border-ink-800 p-6 transition-colors duration-300 hover:border-ink-700 hover:bg-ink-900"
          >
            <h3 className="font-display text-sm font-medium">{platformName[p.id]}</h3>
            <p className="mt-1 text-xs text-ink-500">{p.requirement}</p>
            <HoverBar className="mt-5 w-8" />
            {files.length === 0 ? (
              <p className="mt-4 text-sm text-ink-300">{release ? "Pas encore de fichier pour ce système." : "Bientôt disponible"}</p>
            ) : (
              <ul className="mt-4 space-y-2">
                {files.map((f) => (
                  <li key={f.name}>
                    <a
                      href={f.url}
                      className="group/dl flex items-center justify-between gap-3 rounded-md border border-ink-700 px-3 py-2 text-sm transition-colors hover:border-signal-400 hover:text-signal-300"
                    >
                      <span>
                        {f.label}
                        <span className="block font-mono text-[11px] text-ink-500">
                          {f.arch} · {formatSize(f.size)}
                        </span>
                      </span>
                      <span
                        aria-hidden
                        className="text-ink-500 transition-all duration-300 group-hover/dl:translate-y-0.5 group-hover/dl:text-signal-300"
                      >
                        ↓
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </Item>
        );
      })}
    </Stagger>
  );
}

/** Ligne d'information sur la version publiée (ou son absence). */
export function ReleaseLine({ release }: { release: Release | null }) {
  if (!release) {
    return (
      <Reveal>
      <p className="text-ink-300">
        Aucune version téléchargeable pour l&apos;instant. Les versions publiées apparaissent sur{" "}
        <a href={releasesUrl} className="text-signal-400 hover:text-signal-300">
          GitHub Releases
        </a>
        .
      </p>
      </Reveal>
    );
  }
  const date = new Intl.DateTimeFormat("fr-FR", { dateStyle: "long" }).format(new Date(release.publishedAt));
  return (
    <Reveal>
    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-ink-300">
      <span className="font-mono text-ink-100">v{release.version}</span>
      {release.prerelease && <span className="rounded border border-flare-400/40 px-1.5 py-0.5 font-mono text-[11px] text-flare-400">bêta</span>}
      <span>publiée le {date}</span>
      <a href={release.url} className="group inline-flex items-center gap-1 text-signal-400 hover:text-signal-300">
        notes de version <HoverArrow />
      </a>
      {release.checksums && (
        <a href={release.checksums} className="text-ink-300 underline decoration-ink-700 underline-offset-4 hover:text-ink-100">
          SHA256SUMS.txt
        </a>
      )}
    </p>
    </Reveal>
  );
}
