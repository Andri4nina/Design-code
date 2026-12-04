"use client";

import { useEffect } from "react";

const KEY = "theme";

/** Thème appliqué à `<html data-theme>` : choix enregistré, sinon celui du système. */
export const themeScript = `(()=>{try{var t=localStorage.getItem("${KEY}");if(t!=="light"&&t!=="dark")t=matchMedia("(prefers-color-scheme: light)").matches?"light":"dark";document.documentElement.dataset.theme=t}catch(e){}})()`;

/**
 * Bascule clair / sombre. L'icône affichée dépend de `data-theme` (variante Tailwind `in-data-*`),
 * donc aucun état React à synchroniser au chargement.
 */
export function ThemeToggle() {
  // Sans choix enregistré, suivre le système s'il change pendant la visite.
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: light)");
    const follow = () => {
      if (!localStorage.getItem(KEY)) document.documentElement.dataset.theme = media.matches ? "light" : "dark";
    };
    media.addEventListener("change", follow);
    return () => media.removeEventListener("change", follow);
  }, []);

  const toggle = () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(KEY, next);
    } catch {
      // Stockage indisponible (navigation privée stricte) : le choix vaut pour la page.
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Basculer entre le mode clair et le mode sombre"
      title="Mode clair / sombre"
      className="grid size-8 place-items-center rounded-md border border-ink-700 text-ink-300 transition-colors hover:border-ink-500 hover:text-ink-100"
    >
      {/* Soleil en mode sombre (passer au clair), lune en mode clair. */}
      <svg viewBox="0 0 24 24" aria-hidden className="size-4 fill-none stroke-current stroke-2 in-data-[theme=light]:hidden">
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" strokeLinecap="round" />
      </svg>
      <svg viewBox="0 0 24 24" aria-hidden className="hidden size-4 fill-none stroke-current stroke-2 in-data-[theme=light]:block">
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
