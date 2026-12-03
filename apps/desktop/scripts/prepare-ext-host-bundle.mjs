#!/usr/bin/env node
/**
 * Prépare le serveur VSCodium (Extension Host) à embarquer dans l'installeur :
 * copie de src-tauri/ext-host vers src-tauri/ext-host-bundle, sans les extensions installées
 * pendant le développement, avec l'origine du WebView de production déjà inscrite dans
 * product.json (le dossier d'installation n'a pas à être modifié au lancement).
 *
 * Usage : bun run ext-host:bundle   (après bun run ext-host:fetch)
 */
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const source = join(root, "src-tauri", "ext-host");
const target = join(root, "src-tauri", "ext-host-bundle");

if (!existsSync(join(source, "out", "server-main.js"))) {
  throw new Error("Serveur absent : lancez d'abord « bun run ext-host:fetch ».");
}

// Même valeur que `webview_origin()` (src-tauri/src/sidecars/ext_host.rs) en mode release.
const origin = process.platform === "win32" ? "http://tauri.localhost" : "tauri://localhost";

rmSync(target, { recursive: true, force: true });
cpSync(source, target, {
  recursive: true,
  // Extensions de test du développement : l'application installée part sans extension utilisateur.
  filter: (path) => {
    const rel = relative(source, path);
    return rel !== "user-extensions" && !rel.startsWith(`user-extensions${sep}`);
  },
});

const productPath = join(target, "product.json");
const product = JSON.parse(readFileSync(productPath, "utf8"));
product.webEndpointUrlTemplate = `${origin}/`;
writeFileSync(productPath, JSON.stringify(product, null, 2));

console.log(`✓ ${relative(root, target)} prêt (origine autorisée : ${origin})`);
