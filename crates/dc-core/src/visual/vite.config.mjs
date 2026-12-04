// Généré par Design Code : charge la configuration Vite du projet et y ajoute le plugin de
// l'éditeur visuel, pour l'aperçu uniquement. Supprimer ce dossier est sans conséquence.
import { loadConfigFromFile, mergeConfig } from "vite";
import { designCode } from "./plugin.mjs";

export default async (env) => {
  const loaded = await loadConfigFromFile(env, undefined, process.cwd());
  return mergeConfig(loaded?.config ?? {}, { plugins: [designCode()] });
};
