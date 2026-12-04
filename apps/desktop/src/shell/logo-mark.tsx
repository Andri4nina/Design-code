import { useId } from "react";

/**
 * Logo Design Code « ruban plié » : un D et un C formés d'un même ruban replié.
 * Source : `docs/images/logo-dc.svg` (même dessin que le site).
 * Identifiants uniques (`useId`) : le logo peut figurer plusieurs fois par page.
 */
export function LogoMark({ className }: { className?: string }) {
  const id = useId().replace(/:/g, "");
  const g = (n: number) => `${id}g${n}`;
  return (
    <svg viewBox="0 -24 261 261" aria-hidden className={className}>
      <defs>
        <filter id={`${id}f`} x="0" y="0" width="261" height="222" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
          <feFlood floodOpacity="0" result="bg" />
          <feColorMatrix in="SourceAlpha" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="a" />
          <feOffset dy="8" />
          <feGaussianBlur stdDeviation="6" />
          <feColorMatrix values="0 0 0 0 0.005 0 0 0 0 0.035 0 0 0 0 0.075 0 0 0 0.28 0" />
          <feBlend in2="bg" result="shadow" />
          <feBlend in="SourceGraphic" in2="shadow" result="shape" />
          <feColorMatrix in="SourceAlpha" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0" result="a2" />
          <feOffset dy="1" />
          <feGaussianBlur stdDeviation="0.5" />
          <feComposite in2="a2" operator="arithmetic" k2="-1" k3="1" />
          <feColorMatrix values="0 0 0 0 0.65 0 0 0 0 0.88 0 0 0 0 1 0 0 0 0.38 0" />
          <feBlend mode="screen" in2="shape" />
        </filter>
        <linearGradient id={g(0)} x1="130.5" y1="4" x2="130.5" y2="202" gradientUnits="userSpaceOnUse">
          <stop stopColor="#46BBEF" />
          <stop offset="0.45" stopColor="#1597D2" />
          <stop offset="1" stopColor="#0872B1" />
        </linearGradient>
        <linearGradient id={g(1)} x1="12" y1="103" x2="249" y2="103" gradientUnits="userSpaceOnUse">
          <stop stopColor="#1C95CD" />
          <stop offset="0.3" stopColor="#147FB9" />
          <stop offset="0.51" stopColor="#063967" />
          <stop offset="1" stopColor="#063967" />
        </linearGradient>
        <linearGradient id={g(2)} x1="12" y1="103" x2="249" y2="103" gradientUnits="userSpaceOnUse">
          <stop stopColor="#249FD5" />
          <stop offset="0.25" stopColor="#107DAF" />
          <stop offset="0.5" stopColor="#06426F" />
          <stop offset="1" stopColor="#06426F" />
        </linearGradient>
        <linearGradient id={g(3)} x1="130.5" y1="4" x2="130.5" y2="202" gradientUnits="userSpaceOnUse">
          <stop stopColor="#F38ACA" />
          <stop offset="0.16" stopColor="#C18BDF" />
          <stop offset="0.36" stopColor="#44ADEB" />
          <stop offset="0.65" stopColor="#098ACD" />
          <stop offset="1" stopColor="#006AAF" />
        </linearGradient>
      </defs>
      <g filter={`url(#${id}f)`}>
        <path d="M12 4L46 44V162L12 202V4Z" fill={`url(#${g(0)})`} />
        <path
          d="M12 4H40.795C64.1887 4 86.8419 12.2016 104.813 27.1779L131 49L106 79L77.828 55.5233C68.8931 48.0776 57.6306 44 46 44L12 4Z"
          fill={`url(#${g(1)})`}
        />
        <path
          d="M12 202L46 162C57.6306 162 68.8931 157.922 77.828 150.477L106 127L131 157L104.813 178.822C86.8419 193.798 64.1887 202 40.795 202H12Z"
          fill={`url(#${g(2)})`}
        />
        <path
          d="M131 49L171.931 14.8908C180.375 7.85378 191.02 4 202.012 4H230.666C240.791 4 249 12.2086 249 22.3344V36.3891C249 43.5613 241.452 48.2261 235.037 45.0186C233.697 44.3487 232.22 44 230.722 44H220.715C208.618 44 196.898 48.2146 187.571 55.9192L172.19 68.6255C161.937 77.0956 156 89.7007 156 103C156 116.299 161.937 128.904 172.19 137.375L187.571 150.081C196.898 157.785 208.618 162 220.715 162H230.722C232.22 162 233.697 161.651 235.037 160.981C241.452 157.774 249 162.439 249 169.611V183.666C249 193.791 240.791 202 230.666 202H202.012C191.02 202 180.375 198.146 171.931 191.109L131 157L106 127V79L131 49Z"
          fill={`url(#${g(3)})`}
        />
      </g>
    </svg>
  );
}
