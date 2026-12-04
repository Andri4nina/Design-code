#!/usr/bin/env node
/**
 * Écrit latest.json (manifeste de tauri-plugin-updater) dans le dossier courant, à partir des
 * installeurs et de leurs signatures `.sig` produits par `tauri build` avec createUpdaterArtifacts.
 *
 * Usage (dans le dossier des fichiers de la release) :
 *   node latest-json.mjs v1.2.3 https://github.com/<propriétaire>/<dépôt>
 *
 * Sans aucune signature (secrets absents), n'écrit rien : l'application ne propose alors pas cette
 * version en mise à jour.
 */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";

const [tag, repository] = process.argv.slice(2);
if (!tag || !repository) {
  console.error("usage : latest-json.mjs <tag> <url du dépôt>");
  process.exit(2);
}

// Plateforme du manifeste → fichier installé par la mise à jour.
const PLATFORMS = {
  "windows-x86_64": /-setup\.exe$/,
  "linux-x86_64": /\.AppImage$/,
  "darwin-aarch64": /_aarch64\.app\.tar\.gz$/,
  "darwin-x86_64": /_x64\.app\.tar\.gz$/,
};

const files = readdirSync(".");
const platforms = {};
for (const [platform, pattern] of Object.entries(PLATFORMS)) {
  const file = files.find((f) => pattern.test(f));
  if (!file || !existsSync(`${file}.sig`)) {
    console.warn(`latest.json : pas de fichier signé pour ${platform}`);
    continue;
  }
  platforms[platform] = {
    signature: readFileSync(`${file}.sig`, "utf8").trim(),
    url: `${repository}/releases/download/${tag}/${encodeURIComponent(file)}`,
  };
}

if (Object.keys(platforms).length === 0) {
  console.warn("latest.json non écrit : aucune signature (secret TAURI_SIGNING_PRIVATE_KEY absent ?)");
  process.exit(0);
}

const manifest = {
  version: tag.replace(/^v/, ""),
  pub_date: new Date().toISOString(),
  platforms,
};
writeFileSync("latest.json", `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`latest.json : ${Object.keys(platforms).join(", ")}`);
