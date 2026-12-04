import { useEffect, useRef, useState, type ReactNode } from "react";

export type MenuItem = { key: string; label: ReactNode; hint?: string; onSelect: () => void; disabled?: boolean } | "separator";

/** Menu déroulant léger : se ferme au clic extérieur, avec Échap ou après un choix. */
export function Menu({
  trigger,
  label,
  items,
  align = "left",
  header,
}: {
  trigger: ReactNode;
  label: string;
  items: MenuItem[];
  align?: "left" | "right" | "up";
  header?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", onDown);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={label}
        title={label}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex items-center gap-gutter-xs rounded-sm px-gutter-sm py-1 transition-colors duration-100 hover:bg-ink-800"
      >
        {trigger}
      </button>
      {open && (
        <div
          role="menu"
          className={`absolute z-50 min-w-56 overflow-hidden rounded-md border border-ink-700 bg-ink-900 py-1 shadow-xl shadow-black/40 ${
            align === "up" ? "bottom-0 left-full ml-1" : align === "right" ? "top-full right-0 mt-1" : "top-full left-0 mt-1"
          }`}
        >
          {header}
          {items.map((item, i) =>
            item === "separator" ? (
              <div key={`sep-${i}`} className="my-1 border-t border-ink-800" />
            ) : (
              <button
                key={item.key}
                type="button"
                role="menuitem"
                disabled={item.disabled}
                onClick={() => {
                  setOpen(false);
                  item.onSelect();
                }}
                className="flex w-full items-center justify-between gap-gutter-lg px-gutter-md py-1.5 text-left text-body-sm text-ink-100 hover:bg-ink-800 disabled:opacity-40"
              >
                <span className="flex min-w-0 items-center gap-gutter-sm">{item.label}</span>
                {item.hint && <span className="shrink-0 font-mono text-code-sm text-ink-500">{item.hint}</span>}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}
