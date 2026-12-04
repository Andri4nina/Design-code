/**
 * Versions publiées de l'application, lues sur GitHub Releases.
 *
 * Le site ne montre que des fichiers qui existent réellement dans une release publiée :
 * aucun lien n'est écrit à la main. La liste est mise en cache (rafraîchie toutes les 15 min).
 */
import { cacheLife } from "next/cache";
import { site } from "@/lib/site";

export type Platform = "windows" | "macos" | "linux";

export type Download = {
  platform: Platform;
  /** Libellé court : « Installeur .exe », « AppImage », « Apple Silicon (.dmg) »… */
  label: string;
  /** Architecture affichée : x64, Apple Silicon, Intel. */
  arch: string;
  name: string;
  url: string;
  size: number;
};

export type Release = {
  tag: string;
  version: string;
  prerelease: boolean;
  publishedAt: string;
  url: string;
  downloads: Download[];
  checksums: string | null;
};

type GithubAsset = { name: string; browser_download_url: string; size: number; state?: string };
type GithubRelease = {
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string | null;
  html_url: string;
  assets: GithubAsset[];
};

const repoPath = new URL(site.repository).pathname.replace(/^\//, "");
export const releasesUrl = `${site.repository}/releases`;

function classify(asset: GithubAsset): Download | null {
  const n = asset.name.toLowerCase();
  const base = { name: asset.name, url: asset.browser_download_url, size: asset.size };
  if (n.endsWith("-setup.exe")) return { ...base, platform: "windows", label: "Installeur .exe", arch: "x64" };
  if (n.endsWith(".msi")) return { ...base, platform: "windows", label: "Installeur .msi", arch: "x64" };
  if (n.endsWith(".dmg")) {
    const intel = n.includes("x64") || n.includes("x86_64");
    return { ...base, platform: "macos", label: "Image disque .dmg", arch: intel ? "Intel" : "Apple Silicon" };
  }
  if (n.endsWith(".appimage")) return { ...base, platform: "linux", label: "AppImage", arch: "x64" };
  if (n.endsWith(".deb")) return { ...base, platform: "linux", label: "Paquet .deb (Debian, Ubuntu)", arch: "x64" };
  if (n.endsWith(".rpm")) return { ...base, platform: "linux", label: "Paquet .rpm (Fedora, openSUSE)", arch: "x64" };
  return null;
}

/** Dernière release publiée (bêta comprise), ou `null` s'il n'y en a pas ou si GitHub ne répond pas. */
export async function latestRelease(): Promise<Release | null> {
  "use cache";
  cacheLife({ stale: 300, revalidate: 900, expire: 86400 });

  try {
    const res = await fetch(`https://api.github.com/repos/${repoPath}/releases?per_page=10`, {
      headers: {
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        // Jeton facultatif (variable d'environnement Vercel) : relève la limite de requêtes.
        ...(process.env.GITHUB_TOKEN ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` } : {}),
      },
    });
    if (!res.ok) return null;
    const releases = (await res.json()) as GithubRelease[];
    for (const r of releases) {
      if (r.draft || !r.published_at) continue;
      const assets = r.assets.filter((a) => (a.state ?? "uploaded") === "uploaded");
      const downloads = assets.map(classify).filter((d): d is Download => d !== null);
      if (downloads.length === 0) continue;
      return {
        tag: r.tag_name,
        version: r.tag_name.replace(/^v/, ""),
        // Les releases 0.x sont marquées « dernière » sur GitHub (la mise à jour automatique lit
        // releases/latest) mais restent des bêtas.
        prerelease: r.prerelease || /^v0\./.test(r.tag_name),
        publishedAt: r.published_at,
        url: r.html_url,
        downloads,
        checksums: assets.find((a) => a.name === "SHA256SUMS.txt")?.browser_download_url ?? null,
      };
    }
    return null;
  } catch {
    return null;
  }
}

export function formatSize(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(0)} Mo`;
}

export const platformName: Record<Platform, string> = {
  windows: "Windows",
  macos: "macOS",
  linux: "Linux",
};
