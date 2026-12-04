import type { ReactNode } from "react";
import { LogoMark } from "./logo-mark";

export function Tag({ tone, children, title }: { tone: "ok" | "info" | "warn" | "err"; children: ReactNode; title?: string }) {
  const tones = {
    ok: "border-signal-400/40 text-signal-400",
    info: "border-ink-700 text-ink-300",
    warn: "border-flare-400/40 text-flare-400",
    err: "border-flare-400/60 bg-flare-400/10 text-flare-400",
  };
  return (
    <span title={title} className={`rounded border px-1.5 py-0.5 font-mono text-[10px] whitespace-nowrap ${tones[tone]}`}>
      {children}
    </span>
  );
}

export function Button({
  children,
  onClick,
  variant = "ghost",
  disabled,
  title,
}: {
  children: ReactNode;
  onClick: () => void;
  variant?: "primary" | "ghost";
  disabled?: boolean;
  title?: string;
}) {
  const variants = {
    primary: "bg-signal-400 text-ink-950 hover:bg-signal-400/90",
    ghost: "border border-ink-700 text-ink-300 hover:border-ink-500 hover:text-ink-100",
  };
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={onClick}
      className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-50 ${variants[variant]}`}
    >
      {children}
    </button>
  );
}

export function Logo() {
  return (
    <span className="flex items-center gap-2.5 font-mono text-xs tracking-[0.2em] text-ink-100">
      <LogoMark className="size-4" />
      DESIGN CODE
    </span>
  );
}
