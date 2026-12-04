import manifest from "./material-icons.json";

/**
 * Icônes de fichiers et dossiers du thème Material Icon Theme (paquet `material-icon-theme`, MIT),
 * avec les mêmes règles que VS Code : nom exact, puis extension la plus longue (`test.ts` avant `ts`).
 */
const svgs = import.meta.glob<string>("../../../node_modules/material-icon-theme/icons/*.svg", {
  eager: true,
  query: "?url",
  import: "default",
});

const urls = new Map<string, string>();
for (const [path, url] of Object.entries(svgs)) urls.set(path.slice(path.lastIndexOf("/") + 1, -4), url);

const m = manifest as {
  file: string;
  folder: string;
  folderExpanded: string;
  fileExtensions: Record<string, string>;
  fileNames: Record<string, string>;
  folderNames: Record<string, string>;
  folderNamesExpanded: Record<string, string>;
  paths: Record<string, string>;
};

const url = (icon: string) => urls.get(m.paths[icon] ?? icon) ?? urls.get(m.file)!;

export function fileIcon(name: string): string {
  const lower = name.toLowerCase();
  const byName = m.fileNames[lower];
  if (byName) return url(byName);
  for (let i = lower.indexOf("."); i !== -1; i = lower.indexOf(".", i + 1)) {
    const ext = m.fileExtensions[lower.slice(i + 1)];
    if (ext) return url(ext);
  }
  return url(m.file);
}

export function folderIcon(name: string, open: boolean): string {
  const lower = name.toLowerCase();
  const icon = open ? (m.folderNamesExpanded[lower] ?? m.folderExpanded) : (m.folderNames[lower] ?? m.folder);
  return url(icon);
}
