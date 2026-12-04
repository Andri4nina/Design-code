// Script de sélection de l'éditeur visuel de Design Code, injecté dans la page d'aperçu.
// Dialogue avec Design Code (fenêtre parente) par postMessage : la page et l'IDE n'ont pas la
// même origine. Les cadres sont dessinés avec des styles en ligne : la page n'a pas Tailwind.
(() => {
  if (window.parent === window || window.__designCodeOverlay) return;
  window.__designCodeOverlay = true;

  const ATTR = "data-dc-loc";
  const post = (msg) => window.parent.postMessage({ designCode: 1, ...msg }, "*");
  const frame = (color) => {
    const d = document.createElement("div");
    Object.assign(d.style, {
      position: "fixed",
      pointerEvents: "none",
      zIndex: "2147483647",
      boxSizing: "border-box",
      border: `2px solid ${color}`,
      borderRadius: "2px",
      display: "none",
    });
    document.documentElement.appendChild(d);
    return d;
  };
  const hoverFrame = frame("#38bdf8");
  const selectFrame = frame("#f97316");
  const label = document.createElement("div");
  Object.assign(label.style, {
    position: "fixed",
    pointerEvents: "none",
    zIndex: "2147483647",
    font: "11px/1.4 ui-monospace, monospace",
    background: "#0c4a6e",
    color: "#fff",
    padding: "1px 5px",
    borderRadius: "2px",
    display: "none",
  });
  document.documentElement.appendChild(label);

  let enabled = false;
  let selectedLoc = null;
  let selectedEl = null;
  /** Classes d'origine des éléments modifiés pour l'aperçu temporaire. */
  let previewed = [];

  const place = (d, el) => {
    if (!el || !el.isConnected) {
      d.style.display = "none";
      return null;
    }
    const r = el.getBoundingClientRect();
    Object.assign(d.style, {
      display: "block",
      left: `${r.left}px`,
      top: `${r.top}px`,
      width: `${r.width}px`,
      height: `${r.height}px`,
    });
    return r;
  };
  const target = (e) => (e.target instanceof Element ? e.target.closest(`[${ATTR}]`) : null);
  const all = (loc) => document.querySelectorAll(`[${ATTR}="${CSS.escape(loc)}"]`);
  const describe = (el) => {
    const loc = el.getAttribute(ATTR);
    return {
      loc,
      tag: el.tagName.toLowerCase(),
      className: el.getAttribute("class") ?? "",
      text: (el.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 80),
      instances: all(loc).length,
    };
  };
  const restorePreview = () => {
    for (const [el, cls] of previewed) {
      if (cls === null) el.removeAttribute("class");
      else el.setAttribute("class", cls);
    }
    previewed = [];
  };

  addEventListener(
    "mouseover",
    (e) => {
      if (!enabled) return;
      const el = target(e);
      const r = place(hoverFrame, el);
      if (!r) {
        label.style.display = "none";
        return;
      }
      label.textContent = el.tagName.toLowerCase();
      Object.assign(label.style, {
        display: "block",
        left: `${r.left}px`,
        top: `${Math.max(0, r.top - 18)}px`,
      });
    },
    true,
  );
  const block = (e) => {
    if (enabled && target(e)) {
      e.preventDefault();
      e.stopPropagation();
    }
  };
  for (const type of ["mousedown", "mouseup", "pointerdown", "pointerup", "dblclick", "submit"]) addEventListener(type, block, true);
  addEventListener(
    "click",
    (e) => {
      if (!enabled) return;
      const el = target(e);
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      restorePreview();
      selectedEl = el;
      selectedLoc = el.getAttribute(ATTR);
      place(selectFrame, el);
      post({ type: "select", element: describe(el) });
    },
    true,
  );

  const refresh = () => {
    if (!selectedLoc) return;
    if (!selectedEl || !selectedEl.isConnected || selectedEl.getAttribute(ATTR) !== selectedLoc) {
      selectedEl = all(selectedLoc)[0] ?? null;
    }
    place(selectFrame, selectedEl);
  };
  let scheduled = false;
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      refresh();
      if (selectedEl && previewed.length === 0) post({ type: "update", element: describe(selectedEl) });
    });
  };
  new MutationObserver(schedule).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["class", ATTR] });
  addEventListener("scroll", () => refresh(), true);
  addEventListener("resize", () => refresh());

  addEventListener("message", (e) => {
    if (e.source !== window.parent || !e.data || e.data.designCode !== 1) return;
    const m = e.data;
    if (m.type === "mode") {
      enabled = Boolean(m.enabled);
      document.documentElement.style.cursor = enabled ? "crosshair" : "";
      if (!enabled) {
        place(hoverFrame, null);
        label.style.display = "none";
      }
    } else if (m.type === "select") {
      // Sélection depuis l'IDE (après une modification qui a déplacé l'élément).
      restorePreview();
      selectedLoc = m.loc;
      selectedEl = null;
      refresh();
      if (selectedEl) post({ type: "select", element: describe(selectedEl) });
    } else if (m.type === "clear") {
      restorePreview();
      selectedLoc = null;
      selectedEl = null;
      place(selectFrame, null);
    } else if (m.type === "preview") {
      // Aperçu temporaire : seules les classes déjà présentes dans la feuille de style s'affichent.
      restorePreview();
      if (typeof m.className === "string" && selectedLoc) {
        for (const el of all(selectedLoc)) {
          previewed.push([el, el.getAttribute("class")]);
          el.setAttribute("class", m.className);
        }
        refresh();
      }
    } else if (m.type === "endPreview") {
      restorePreview();
      refresh();
    }
  });

  post({ type: "ready" });
})();
