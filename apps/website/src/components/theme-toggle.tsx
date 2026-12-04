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

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    const apply = () => {
      document.documentElement.dataset.theme = next;
      try {
        localStorage.setItem(KEY, next);
      } catch {
        // Stockage indisponible (navigation privée stricte) : le choix vaut pour la page.
      }
    };
    // Cercle qui s'étend depuis le bouton (View Transitions) ; bref et déclenché par un clic, il est
    // joué même avec « réduire les animations », comme les entrées du site.
    if (!document.startViewTransition) return apply();
    const { clientX: x, clientY: y } = event;
    const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    const transition = document.startViewTransition(apply);
    void transition.ready.then(() => {
      document.documentElement.animate(
        { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
        { duration: 550, easing: "cubic-bezier(0.22, 1, 0.36, 1)", pseudoElement: "::view-transition-new(root)" },
      );
    });
  };

  return (
    <button
      type="button"
      onClick={toggle}
      aria-label="Basculer entre le mode clair et le mode sombre"
      title="Mode clair / sombre"
      className="group relative grid size-8 place-items-center overflow-hidden rounded-md border border-ink-700 text-ink-300 transition-colors hover:border-ink-500 hover:text-ink-100 active:scale-95"
    >
      {/* Soleil en mode sombre (passer au clair), lune en mode clair : l'un tourne et sort, l'autre entre. */}
      <svg
        viewBox="0 0 24 24"
        aria-hidden
        className="col-start-1 row-start-1 size-4 fill-none stroke-current stroke-2 transition-all duration-500 ease-out group-hover:rotate-45 in-data-[theme=light]:scale-0 in-data-[theme=light]:rotate-90 in-data-[theme=light]:opacity-0"
      >
        <circle cx="12" cy="12" r="4" />
        <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" strokeLinecap="round" />
      </svg>
      <svg
        viewBox="0 0 24 24"
        aria-hidden
        className="col-start-1 row-start-1 size-4 -rotate-90 scale-0 fill-none stroke-current stroke-2 opacity-0 transition-all duration-500 ease-out in-data-[theme=light]:rotate-0 in-data-[theme=light]:scale-100 in-data-[theme=light]:opacity-100 in-data-[theme=light]:group-hover:-rotate-12"
      >
        <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" strokeLinejoin="round" />
      </svg>
    </button>
  );
}
