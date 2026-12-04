import { routes, type VercelConfig } from "@vercel/config/v1";

/**
 * Configuration Vercel du site officiel.
 * Dans le dashboard Vercel : Root Directory = apps/website.
 *
 * Branches :
 *  - main        → Production
 *  - stage/test  → Preview (tests)
 *  - stage/dev   → Preview (développement)
 *  - feat/*, fix/* → Preview par branche
 */
export const config: VercelConfig = {
  framework: "nextjs",
  // bun.lock est au format 2 (bun 1.4) ; le bun préinstallé par Vercel (1.3.x) ne le lit pas.
  // On installe donc avec la même version que celle du poste de développement.
  installCommand: "bunx bun@1.4.4 install --frozen-lockfile",
  buildCommand: "bun run build",
  headers: [
    routes.header("/(.*)", [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
    ]),
  ],
};
