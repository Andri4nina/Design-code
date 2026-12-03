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
  installCommand: "bun install --frozen-lockfile",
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
