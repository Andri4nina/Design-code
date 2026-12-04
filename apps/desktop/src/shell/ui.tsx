import type { ReactNode } from "react";
import { LogoMark } from "./logo-mark";

/** Pastille d'état (texte court, police mono). */
export function Tag({ tone, children, title }: { tone: "ok" | "info" | "warn" | "err"; children: ReactNode; title?: string }) {
  const tones = {
    ok: "border-signal-400/40 bg-signal-400/10 text-signal-400",
    info: "border-ink-700 bg-ink-800 text-ink-300",
    warn: "border-flare-400/40 bg-flare-400/10 text-flare-400",
    err: "border-flare-400/60 bg-flare-400/15 text-flare-400",
  };
  return (
    <span title={title} className={`rounded-sm border px-gutter-xs py-px font-mono text-code-sm whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

/** Bouton du design : primaire (signal), secondaire (surface bordée) ou discret. */
export function Button({
  children,
  onClick,
  variant = "secondary",
  disabled,
  title,
  wide,
}: {
  children: ReactNode;
  onClick: () => void;
  variant?: "primary" | "secondary" | "ghost";
  disabled?: boolean;
  title?: string;
  /** Pleine largeur (barres d'action des inspecteurs). */
  wide?: boolean;
}) {
  const variants = {
    primary: "bg-signal-400 font-semibold text-ink-950 hover:bg-signal-300",
    secondary: "border border-ink-600 bg-ink-800 text-ink-100 hover:bg-ink-700",
    ghost: "text-ink-300 hover:bg-ink-800 hover:text-ink-100",
  };
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex items-center justify-center gap-gutter-xs rounded px-gutter-sm py-1 text-label-sm whitespace-nowrap transition-colors duration-100 ease-out disabled:cursor-not-allowed disabled:opacity-40 ${
        wide ? "w-full py-gutter-xs text-label-md" : ""
      } ${variants[variant]}`}
    >
      {children}
    </button>
  );
}

/** Titre de section en petites capitales. */
export function SectionLabel({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={`text-label-sm tracking-wider text-ink-300 uppercase ${className ?? ""}`}>{children}</span>;
}

/** Bouton carré à icône (barres d'outils). */
export function IconButton({
  label,
  onClick,
  active,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`inline-flex size-7 items-center justify-center rounded transition-colors duration-100 disabled:opacity-40 ${
        active ? "bg-ink-700 text-signal-400" : "text-ink-300 hover:bg-ink-800 hover:text-ink-100"
      }`}
    >
      {children}
    </button>
  );
}

/** Barre d'outils d'une vue (40 px, sous la barre globale). */
export function Toolbar({ children }: { children: ReactNode }) {
  return (
    <div className="flex h-10 shrink-0 items-center justify-between gap-gutter-md border-b border-ink-800 bg-ink-900 px-gutter-md">
      {children}
    </div>
  );
}

/** Onglets segmentés (Kanban / Liste, Desktop / Mobile…). */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon?: ReactNode }[];
  onChange: (value: T) => void;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex items-center gap-gutter-xs rounded border border-ink-800 bg-ink-950 p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="tab"
          aria-selected={o.value === value}
          title={o.label}
          onClick={() => onChange(o.value)}
          className={`inline-flex items-center gap-gutter-xs rounded-sm px-gutter-sm py-0.5 text-label-sm ${
            o.value === value ? "bg-ink-700 text-ink-100" : "text-ink-500 hover:text-ink-100"
          }`}
        >
          {o.icon}
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-gutter-xs font-display text-title-sm tracking-tight text-ink-100">
      <LogoMark className="size-4" />
      DESIGN CODE
    </span>
  );
}
