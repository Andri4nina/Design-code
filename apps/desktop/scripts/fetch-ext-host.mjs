#!/usr/bin/env node
/**
 * Télécharge le serveur VSCodium (REH, licence MIT) qui sert d'Extension Host Node.js,
 * vérifie sa somme SHA-256, l'extrait dans src-tauri/ext-host, l'aligne sur la version
 * de VS Code embarquée par monaco-vscode-api, puis installe les extensions de test depuis Open VSX.
 *
 * Usage : bun run ext-host:fetch
 * On n'utilise PAS le serveur VS Code de Microsoft : sa licence le réserve aux produits Microsoft.
 */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const VSCODIUM_VERSION = "1.143.17232";
const TEST_EXTENSIONS = [
  "zhuangtongfa.material-theme", // thème (déclaratif)
  "redhat.vscode-yaml", // langage via serveur LSP Node.js
  "usernamehw.errorlens", // extension d'interface (décorations)
];

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const target = join(root, "src-tauri", "ext-host");

const platform = { win32: "win32", linux: "linux", darwin: "darwin" }[process.platform];
// DC_REH_ARCH : architecture cible différente de celle de la machine (build macOS Intel sur Apple Silicon).
const arch = { x64: "x64", arm64: "arm64" }[process.env.DC_REH_ARCH ?? process.arch];
if (!platform || !arch) throw new Error(`Plateforme non supportée : ${process.platform}-${process.arch}`);

const asset = `vscodium-reh-${platform}-${arch}-${VSCODIUM_VERSION}.tar.gz`;
const base = `https://github.com/VSCodium/vscodium/releases/download/${VSCODIUM_VERSION}`;

// Commit VS Code du client : le serveur refuse un client dont le commit diffère.
const productJs = readFileSync(
  join(root, "node_modules/@codingame/monaco-vscode-api/vscode/src/vs/platform/product/common/product.js"),
  "utf8",
);
const clientCommit = productJs.match(/commit: '([0-9a-f]{40})'/)?.[1];
const clientVersion = productJs.match(/version: '([^']+)'/)?.[1];
if (!clientCommit) throw new Error("Commit VS Code du client introuvable");

async function download(url) {
  const res = await fetch(url, { redirect: "follow" });
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} — ${url}`);
  return Buffer.from(await res.arrayBuffer());
}

console.log(`→ ${asset}`);
const archive = await download(`${base}/${asset}`);
const expected = (await download(`${base}/${asset}.sha256`)).toString("utf8").trim().split(/\s+/)[0].toLowerCase();
const actual = createHash("sha256").update(archive).digest("hex");
if (actual !== expected) throw new Error(`SHA-256 invalide : attendu ${expected}, obtenu ${actual}`);
console.log(`✓ SHA-256 vérifié (${(archive.length / 1e6).toFixed(1)} Mo)`);

const tmp = mkdtempSync(join(tmpdir(), "dc-ext-host-"));
const archivePath = join(tmp, asset);
writeFileSync(archivePath, archive);
const extractDir = join(tmp, "x");
mkdirSync(extractDir);
// Sous Windows, utiliser le tar.exe du système (le tar GNU de Git Bash lit « C: » comme un hôte distant)
const tarBin = process.platform === "win32" ? join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe") : "tar";
execFileSync(tarBin, ["-xzf", archivePath, "-C", extractDir], { stdio: "inherit" });

// L'archive peut contenir un dossier racine unique
let serverRoot = extractDir;
const entries = readdirSync(extractDir);
if (entries.length === 1 && !existsSync(join(extractDir, "product.json"))) serverRoot = join(extractDir, entries[0]);

rmSync(target, { recursive: true, force: true });
mkdirSync(dirname(target), { recursive: true });
cpSync(serverRoot, target, { recursive: true }); // copie : le dossier temporaire peut être sur un autre disque
rmSync(tmp, { recursive: true, force: true });

const productPath = join(target, "product.json");
const product = JSON.parse(readFileSync(productPath, "utf8"));
product.designCodeOriginalCommit ??= product.commit;
product.commit = clientCommit;
writeFileSync(productPath, JSON.stringify(product, null, 2));
console.log(`✓ Serveur VSCodium ${product.version} aligné sur le client VS Code ${clientVersion} (${clientCommit.slice(0, 8)})`);

const node = join(target, process.platform === "win32" ? "node.exe" : "node");
const extensionsDir = join(target, "user-extensions");
// Build d'installeur (CI) : les extensions de test ne sont pas embarquées, inutile de les installer.
const testExtensions = process.env.DC_SKIP_TEST_EXTENSIONS ? [] : TEST_EXTENSIONS;
for (const id of testExtensions) {
  console.log(`→ installation ${id} (Open VSX)`);
  execFileSync(node, [join(target, "out", "server-main.js"), "--extensions-dir", extensionsDir, "--install-extension", id], {
    cwd: target,
    stdio: "inherit",
  });
}
console.log("✓ Extension Host prêt");
