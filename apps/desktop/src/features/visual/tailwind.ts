/**
 * Manipulation de listes de classes Tailwind pour les réglages rapides de l'inspecteur.
 * Seules les classes de base sont touchées (pas `md:p-4`, `hover:…`, ni valeurs arbitraires).
 */

/** Échelle d'espacement par défaut de Tailwind. */
export const SPACING = [
  "0", "px", "0.5", "1", "1.5", "2", "2.5", "3", "3.5", "4", "5", "6", "7", "8", "9", "10", "11", "12",
  "14", "16", "20", "24", "28", "32", "36", "40", "44", "48", "52", "56", "60", "64", "72", "80", "96",
];

export const TEXT_SIZES = ["text-xs", "text-sm", "text-base", "text-lg", "text-xl", "text-2xl", "text-3xl", "text-4xl", "text-5xl", "text-6xl"];
export const FONT_WEIGHTS = ["font-light", "font-normal", "font-medium", "font-semibold", "font-bold", "font-extrabold"];
export const RADII = ["rounded-none", "rounded-sm", "rounded", "rounded-md", "rounded-lg", "rounded-xl", "rounded-2xl", "rounded-3xl", "rounded-full"];

export function tokenize(classes: string): string[] {
  return classes.split(/\s+/).filter(Boolean);
}

/** Valeur d'espacement actuelle de `prefix` (`p`, `px`, `gap`…), ou `null`. */
export function spacingValue(tokens: string[], prefix: string): string | null {
  for (const t of tokens) {
    if (t.startsWith(`${prefix}-`)) {
      const v = t.slice(prefix.length + 1);
      if (SPACING.includes(v)) return v;
    }
  }
  return null;
}

/** Passe `prefix` à la valeur d'espacement suivante (`+1`) ou précédente (`-1`). */
export function stepSpacing(tokens: string[], prefix: string, dir: 1 | -1): string[] {
  const current = spacingValue(tokens, prefix);
  if (current === null) return dir > 0 ? [...tokens, `${prefix}-1`] : tokens;
  const index = SPACING.indexOf(current) + dir;
  const next = index < 0 ? null : SPACING[Math.min(index, SPACING.length - 1)];
  const without = tokens.filter((t) => t !== `${prefix}-${current}`);
  return next === null ? without : replaceAt(tokens, `${prefix}-${current}`, `${prefix}-${next}`);
}

/** Remplace la classe de `options` présente (s'il y en a une) par `value` (`null` : retirer). */
export function choose(tokens: string[], options: string[], value: string | null): string[] {
  const existing = tokens.find((t) => options.includes(t));
  if (existing === undefined) return value === null ? tokens : [...tokens, value];
  return value === null ? tokens.filter((t) => t !== existing) : replaceAt(tokens, existing, value);
}

function replaceAt(tokens: string[], from: string, to: string): string[] {
  return tokens.map((t) => (t === from ? to : t));
}

/** Classes retirées et ajoutées entre deux listes. */
export function diff(before: string[], after: string[]) {
  return {
    removed: before.filter((t) => !after.includes(t)),
    added: after.filter((t) => !before.includes(t)),
    reordered: before.join(" ") !== after.join(" "),
  };
}
