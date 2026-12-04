// Génère src/features/explorer/material-icons.json à partir du paquet `material-icon-theme` (MIT) :
// correspondances nom de fichier / extension / nom de dossier → icône. Les SVG restent dans le paquet.
// Usage : bun run icons:material (à relancer après une mise à jour du paquet).
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";

const require = createRequire(import.meta.url);
const { generateManifest } = require("material-icon-theme/dist/module/index.cjs");
const m = generateManifest();

// Seules les icônes dont le fichier SVG ne porte pas le nom de l'icône sont listées.
const paths = {};
for (const [name, def] of Object.entries(m.iconDefinitions)) {
  const file = def.iconPath.replace("./../icons/", "").replace(/\.svg$/, "");
  if (file !== name) paths[name] = file;
}
const out = {
  file: m.file,
  folder: m.folder,
  folderExpanded: m.folderExpanded,
  fileExtensions: m.fileExtensions,
  fileNames: m.fileNames,
  folderNames: m.folderNames,
  folderNamesExpanded: m.folderNamesExpanded,
  paths,
};
writeFileSync(new URL("../src/features/explorer/material-icons.json", import.meta.url), JSON.stringify(out));
console.log("material-icons.json :", Object.keys(m.iconDefinitions).length, "icônes");
