import type { MetadataRoute } from "next";
import { isProduction, site } from "@/lib/site";

export default function robots(): MetadataRoute.Robots {
  // Les déploiements de preview (stage/*, feat/*, fix/*) ne sont jamais indexés.
  if (!isProduction) {
    return { rules: { userAgent: "*", disallow: "/" } };
  }

  return {
    rules: { userAgent: "*", allow: "/", disallow: ["/api/"] },
    sitemap: `${site.url}/sitemap.xml`,
  };
}
