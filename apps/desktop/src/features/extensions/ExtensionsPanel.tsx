import { useCallback, useEffect, useState } from "react";
import { ask, open } from "@tauri-apps/plugin-dialog";
import {
  getService,
  IExtensionGalleryService,
  IExtensionService,
  IProductService,
  IWorkbenchExtensionEnablementService,
  IWorkbenchExtensionManagementService,
} from "@codingame/monaco-vscode-api/services";
import { CancellationTokenSource } from "@codingame/monaco-vscode-api/vscode/vs/base/common/cancellation";
import * as monaco from "monaco-editor";

import { Button, Tag } from "../../shell/ui";
import { compatibility, uriPath, type Compat, type Manifest } from "./compat";

/** `ExtensionType.User` (extensions installées par l'utilisateur, hors extensions intégrées). */
const USER = 1;
/** `EnablementState.DisabledByTrustRequirement` */
const DISABLED_BY_TRUST = 0;

type Installed = {
  id: string;
  name: string;
  version: string;
  publisher: string;
  compat: Compat;
  running: boolean;
  activated: boolean;
  restricted: boolean;
  errors: string[];
  local: unknown;
};

type GalleryItem = {
  id: string;
  name: string;
  publisher: string;
  version: string;
  description: string;
  installs: number;
  raw: unknown;
};

type View = "installed" | "gallery";

const lower = (id: string) => id.toLowerCase();
const formatCount = (n: number) =>
  n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)} M` : n >= 1000 ? `${Math.round(n / 1000)} k` : String(n);

/**
 * Extensions : installées (avec compatibilité et état) et recherche dans Open VSX.
 * L'installation est faite par le serveur VSCodium (Extension Host Node), dans son dossier d'extensions.
 */
export function ExtensionsPanel({ authority, trusted }: { authority: string; trusted: boolean }) {
  const [view, setView] = useState<View>("installed");
  const [installed, setInstalled] = useState<Installed[]>([]);
  const [builtins, setBuiltins] = useState<string[]>([]);
  const [showBuiltins, setShowBuiltins] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [staleRunning, setStaleRunning] = useState<string[]>([]);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [error, setError] = useState<string | null>(null);

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GalleryItem[]>([]);
  const [searching, setSearching] = useState(false);
  const [total, setTotal] = useState(0);

  const refresh = useCallback(async () => {
    const [mgmt, exts, enablement, product] = await Promise.all([
      getService(IWorkbenchExtensionManagementService),
      getService(IExtensionService),
      getService(IWorkbenchExtensionEnablementService),
      getService(IProductService),
    ]);
    const locals = await mgmt.getInstalled(USER);
    const status = exts.getExtensionsStatus();
    const running = new Map(exts.extensions.map((d) => [lower(d.identifier.value), d]));
    const installedIds = new Set(locals.map((l) => lower(l.identifier.id)));

    setInstalled(
      locals
        .map((l) => {
          const desc = running.get(lower(l.identifier.id));
          const s = desc ? status[desc.identifier.value] : undefined;
          const errors = [
            ...(s?.messages ?? []).filter((m) => m.type === 3).map((m) => m.message),
            ...(s?.runtimeErrors ?? []).map((e) => e.message),
          ];
          return {
            id: l.identifier.id,
            name: l.manifest.displayName ?? l.manifest.name,
            version: l.manifest.version,
            publisher: l.publisherDisplayName ?? l.manifest.publisher,
            compat: compatibility(l.manifest as Manifest, product.version, product.date),
            running: Boolean(desc),
            activated: Boolean(s?.activationStarted),
            restricted: enablement.getEnablementState(l) === DISABLED_BY_TRUST,
            errors,
            local: l,
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name)),
    );
    setBuiltins(
      exts.extensions
        .filter((d) => d.isBuiltin)
        .map((d) => d.identifier.value)
        .sort(),
    );
    // Une extension désinstallée reste chargée dans l'Extension Host jusqu'au rechargement.
    setStaleRunning(
      exts.extensions.filter((d) => !d.isBuiltin && !installedIds.has(lower(d.identifier.value))).map((d) => d.identifier.value),
    );
  }, []);

  useEffect(() => {
    const subs: { dispose(): void }[] = [];
    let disposed = false;
    const safeRefresh = () => void refresh().catch((e: unknown) => setError(String(e)));
    void Promise.all([
      getService(IExtensionService),
      getService(IWorkbenchExtensionManagementService),
      getService(IWorkbenchExtensionEnablementService),
    ]).then(([exts, mgmt, enablement]) => {
      if (disposed) return;
      subs.push(
        exts.onDidChangeExtensions(safeRefresh),
        exts.onDidChangeExtensionsStatus(safeRefresh),
        mgmt.onDidInstallExtensions(safeRefresh),
        mgmt.onDidUninstallExtension(safeRefresh),
        enablement.onEnablementChanged(safeRefresh),
      );
      safeRefresh();
    });
    return () => {
      disposed = true;
      subs.forEach((s) => s.dispose());
    };
  }, [refresh]);

  // Recherche Open VSX (300 ms après la dernière frappe, requête précédente annulée).
  useEffect(() => {
    const text = query.trim();
    if (!text) {
      setResults([]);
      setTotal(0);
      return;
    }
    const cts = new CancellationTokenSource();
    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const gallery = await getService(IExtensionGalleryService);
        const pager = await gallery.query({ text, pageSize: 30 }, cts.token);
        if (cts.token.isCancellationRequested) return;
        setTotal(pager.total);
        setResults(
          pager.firstPage.map((g) => ({
            id: g.identifier.id,
            name: g.displayName || g.name,
            publisher: g.publisherDisplayName,
            version: g.version,
            description: g.description,
            installs: g.installCount,
            raw: g,
          })),
        );
        setError(null);
      } catch (e) {
        if (!cts.token.isCancellationRequested) setError(`Open VSX : ${e instanceof Error ? e.message : String(e)}`);
      } finally {
        if (!cts.token.isCancellationRequested) setSearching(false);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      cts.cancel();
      cts.dispose();
    };
  }, [query]);

  const withBusy = async (id: string, action: () => Promise<unknown>) => {
    setBusy((s) => new Set(s).add(lower(id)));
    setError(null);
    try {
      await action();
      await refresh();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy((s) => {
        const n = new Set(s);
        n.delete(lower(id));
        return n;
      });
    }
  };

  const install = (item: GalleryItem) =>
    withBusy(item.id, async () => {
      const mgmt = await getService(IWorkbenchExtensionManagementService);
      const raw = item.raw as Parameters<typeof mgmt.installFromGallery>[0];
      const can = await mgmt.canInstall(raw);
      if (can !== true) throw new Error(can.value);
      await mgmt.installFromGallery(raw);
    });

  const uninstall = (ext: Installed) =>
    withBusy(ext.id, async () => {
      const mgmt = await getService(IWorkbenchExtensionManagementService);
      await mgmt.uninstall(ext.local as Parameters<typeof mgmt.uninstall>[0]);
    });

  const installVsix = async () => {
    const file = await open({ multiple: false, directory: false, filters: [{ name: "Extension VS Code", extensions: ["vsix"] }] });
    if (typeof file !== "string") return;
    const ok = await ask(
      "Ce fichier n'a pas été vérifié par Open VSX. N'installez que des extensions dont vous connaissez la provenance, " +
        "et vérifiez leur licence : certaines (notamment de Microsoft) n'autorisent leur usage que dans VS Code.",
      { title: "Installer depuis un fichier .vsix", kind: "warning", okLabel: "Installer", cancelLabel: "Annuler" },
    );
    if (!ok) return;
    await withBusy(file, async () => {
      const mgmt = await getService(IWorkbenchExtensionManagementService);
      // Le serveur tourne sur cette machine : il lit le fichier directement.
      await mgmt.install(monaco.Uri.from({ scheme: "vscode-remote", authority, path: uriPath(file) }) as never);
    });
  };

  const installedIds = new Set(installed.map((e) => lower(e.id)));

  const tab = (v: View, label: string) => (
    <button
      type="button"
      aria-pressed={view === v}
      onClick={() => setView(v)}
      className={`font-mono text-[11px] tracking-[0.2em] ${view === v ? "text-ink-100" : "text-ink-500 hover:text-ink-300"}`}
    >
      {label}
    </button>
  );

  return (
    <aside className="flex w-80 shrink-0 flex-col border-l border-ink-800">
      <div className="flex items-center gap-4 border-b border-ink-800 px-4 py-2.5">
        {tab("installed", `INSTALLÉES (${installed.length})`)}
        {tab("gallery", "OPEN VSX")}
        <button
          type="button"
          onClick={() => void installVsix().catch((e: unknown) => setError(String(e)))}
          className="ml-auto text-[11px] text-ink-500 hover:text-ink-300"
          title="Installer une extension depuis un fichier .vsix"
        >
          .vsix…
        </button>
      </div>

      {staleRunning.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-b border-ink-800 bg-ink-900 px-4 py-2 text-[11px] text-ink-300">
          <span>
            {staleRunning.length} extension{staleRunning.length > 1 ? "s" : ""} désinstallée
            {staleRunning.length > 1 ? "s" : ""} encore chargée{staleRunning.length > 1 ? "s" : ""}.
          </span>
          <Button onClick={() => location.reload()}>Recharger</Button>
        </div>
      )}
      {error && (
        <p role="alert" className="border-b border-ink-800 px-4 py-2 text-[11px] break-words text-flare-400">
          {error}
        </p>
      )}

      {view === "installed" ? (
        <ul className="min-h-0 flex-1 overflow-auto py-1 text-xs">
          {!trusted && (
            <li className="px-4 py-2 text-[11px] text-ink-500">
              Mode restreint : les extensions qui ne déclarent pas fonctionner sans confiance sont désactivées.
            </li>
          )}
          {installed.length === 0 && (
            <li className="px-4 py-2 text-[11px] text-ink-500">Aucune extension installée. Cherchez-en dans Open VSX.</li>
          )}
          {installed.map((e) => {
            const open = expanded === e.id;
            return (
              <li key={e.id} className="border-b border-ink-900 px-4 py-2">
                <button type="button" onClick={() => setExpanded(open ? null : e.id)} className="flex w-full items-start gap-2 text-left">
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-ink-100">{e.name}</span>
                    <span className="block truncate font-mono text-[10px] text-ink-500">
                      {e.id}@{e.version}
                    </span>
                  </span>
                  <span className="flex shrink-0 flex-wrap justify-end gap-1">
                    {e.compat.level === "unsupported" && <Tag tone="err">incompatible</Tag>}
                    {e.compat.level === "partial" && <Tag tone="warn">partiel</Tag>}
                    {e.restricted ? (
                      <Tag tone="warn">mode restreint</Tag>
                    ) : e.activated ? (
                      <Tag tone="ok">actif</Tag>
                    ) : e.running ? (
                      <Tag tone="info">chargé</Tag>
                    ) : (
                      <Tag tone="info">inactif</Tag>
                    )}
                    {e.errors.length > 0 && <Tag tone="err">{e.errors.length} err</Tag>}
                  </span>
                </button>
                {open && (
                  <div className="mt-2 flex flex-col gap-1.5 text-[11px] text-ink-300">
                    <span className="text-ink-500">Éditeur : {e.publisher}</span>
                    {e.compat.notes.map((n) => (
                      <span key={n}>· {n}</span>
                    ))}
                    {e.compat.level === "ok" && <span>· Aucune limite connue dans Design Code.</span>}
                    {e.restricted && <span>· Désactivée tant que ce dossier n&apos;est pas approuvé.</span>}
                    {e.errors.map((m, i) => (
                      <span key={i} className="break-words text-flare-400">
                        · {m}
                      </span>
                    ))}
                    <span className="pt-1">
                      <Button disabled={busy.has(lower(e.id))} onClick={() => void uninstall(e)}>
                        {busy.has(lower(e.id)) ? "Désinstallation…" : "Désinstaller"}
                      </Button>
                    </span>
                  </div>
                )}
              </li>
            );
          })}
          <li className="px-4 py-2">
            <button type="button" onClick={() => setShowBuiltins((v) => !v)} className="text-[11px] text-ink-500 hover:text-ink-300">
              {showBuiltins ? "▾" : "▸"} Intégrées ({builtins.length})
            </button>
            {showBuiltins && (
              <ul className="mt-1 font-mono text-[10px] text-ink-500">
                {builtins.map((id) => (
                  <li key={id} className="truncate py-0.5">
                    {id}
                  </li>
                ))}
              </ul>
            )}
          </li>
        </ul>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="border-b border-ink-800 p-2">
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Rechercher dans Open VSX"
              aria-label="Rechercher une extension dans Open VSX"
              spellCheck={false}
              className="w-full rounded border border-ink-700 bg-ink-900 px-2 py-1 text-xs text-ink-100 outline-none placeholder:text-ink-500 focus:border-signal-400/60"
            />
            <p className="mt-1 font-mono text-[10px] text-ink-500">
              {searching ? "recherche…" : query.trim() ? `${total} extension${total > 1 ? "s" : ""}` : "open-vsx.org"}
            </p>
          </div>
          <ul className="min-h-0 flex-1 overflow-auto text-xs">
            {results.map((g) => {
              const has = installedIds.has(lower(g.id));
              const working = busy.has(lower(g.id));
              return (
                <li key={g.id} className="flex flex-col gap-1 border-b border-ink-900 px-4 py-2">
                  <div className="flex items-start gap-2">
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-ink-100">{g.name}</span>
                      <span className="block truncate font-mono text-[10px] text-ink-500">
                        {g.publisher} · v{g.version} · {formatCount(g.installs)} téléchargements
                      </span>
                    </span>
                    {has ? (
                      <Tag tone="ok">installée</Tag>
                    ) : (
                      <Button variant="primary" disabled={working} onClick={() => void install(g)}>
                        {working ? "Installation…" : "Installer"}
                      </Button>
                    )}
                  </div>
                  <p className="line-clamp-2 text-[11px] text-ink-300">{g.description}</p>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </aside>
  );
}
