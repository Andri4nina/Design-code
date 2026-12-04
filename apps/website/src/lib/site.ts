/**
 * Configuration centrale du site officiel Design Code.
 * Toutes les données SEO (metadata, sitemap, robots, JSON-LD) en dépendent.
 */

function resolveSiteUrl(): string {
  // 1. URL explicite (à définir dans Vercel une fois le domaine choisi)
  if (process.env.NEXT_PUBLIC_SITE_URL) {
    return process.env.NEXT_PUBLIC_SITE_URL.replace(/\/$/, "");
  }
  // 2. Domaine de production fourni automatiquement par Vercel
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) {
    return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  }
  // 3. Développement local
  return "http://localhost:3000";
}

export const site = {
  name: "Design Code",
  tagline: "Code beyond boundaries.",
  description:
    "Design Code est un environnement de développement nouvelle génération qui réunit code, design visuel, preview interactif, IA, gestion de tâches, qualité du code, tests et CI/CD dans un seul espace.",
  url: resolveSiteUrl(),
  locale: "fr_FR",
  lang: "fr",
  repository: "https://github.com/Andri4nina/Design-code",
  keywords: [
    "Design Code",
    "IDE",
    "environnement de développement",
    "visual editor",
    "preview interactif",
    "agent IA",
    "SonarQube",
    "CI/CD",
    "AutoDevOps",
    "Tauri",
    "Rust",
    "extensions VS Code",
    "Open VSX",
    "éditeur visuel Tailwind",
    "IDE gratuit",
    "IDE open source",
    "télécharger IDE",
    "IDE Windows macOS Linux",
    "React",
    "Vite",
    "Next.js",
  ],
} as const;

/**
 * Seuls les environnements de production sont indexés.
 * Les previews Vercel (stage/dev, stage/test, feat/*, fix/*) sont en noindex.
 */
export const isProduction =
  process.env.VERCEL_ENV === "production" ||
  (!process.env.VERCEL_ENV && process.env.NODE_ENV === "production");

/**
 * Pages publiques du site. Le sitemap est généré à partir de cette liste :
 * ajouter ici chaque nouvelle page réellement publiée.
 */
export const publicRoutes: {
  path: string;
  changeFrequency: "daily" | "weekly" | "monthly" | "yearly";
  priority: number;
}[] = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/telecharger", changeFrequency: "weekly", priority: 0.9 },
];
