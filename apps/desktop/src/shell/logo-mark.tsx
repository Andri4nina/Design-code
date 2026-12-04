import { useId } from "react";

/**
 * Logo Design Code : un D (vert) et un C (bleu) entrelacés comme deux maillons, le D passe
 * au-dessus en haut, le C en bas. Source : `docs/images/logo-dc.svg` (même dessin que le site).
 * Identifiants de dégradés uniques (`useId`) : le logo peut figurer plusieurs fois par page.
 */
export function LogoMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const d = `${id}d`;
  const c = `${id}c`;
  const D = "M20 44 H76 A84 84 0 0 1 76 212 H20 Z M54 78 H76 A50 50 0 0 1 76 178 H54 Z";
  const C = "M233.4 68.6 A84 84 0 1 0 233.4 187.4 L209.4 163.4 A50 50 0 1 1 209.4 92.6 Z";
  return (
    <svg viewBox="0 0 256 256" aria-hidden className={className}>
      <defs>
        <linearGradient id={`${d}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6ee7a8" />
          <stop offset="1" stopColor="#059669" />
        </linearGradient>
        <linearGradient id={`${c}g`} x1="1" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#38bdf8" />
          <stop offset="1" stopColor="#0e7490" />
        </linearGradient>
        <clipPath id={`${c}k`}>
          <path d={C} />
        </clipPath>
        <clipPath id={`${d}k`}>
          <path d={D} clipRule="evenodd" />
        </clipPath>
        <clipPath id={`${id}low`}>
          <rect x="0" y="128" width="256" height="128" />
        </clipPath>
        <filter id={`${id}blur`} x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="5" />
        </filter>
      </defs>
      <path d={C} fill={`url(#${c}g)`} />
      <g clipPath={`url(#${c}k)`}>
        <path d={D} fillRule="evenodd" fill="#000" opacity=".5" filter={`url(#${id}blur)`} transform="translate(4 3)" />
      </g>
      <path d={D} fillRule="evenodd" fill={`url(#${d}g)`} />
      <g clipPath={`url(#${id}low)`}>
        <g clipPath={`url(#${d}k)`}>
          <path d={C} fill="#000" opacity=".5" filter={`url(#${id}blur)`} transform="translate(-4 -3)" />
        </g>
        <path d={C} fill={`url(#${c}g)`} />
      </g>
    </svg>
  );
}
