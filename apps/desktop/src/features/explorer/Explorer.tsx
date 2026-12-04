import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { getService, IFileService } from "@codingame/monaco-vscode-api/services";
import type * as monaco from "monaco-editor";
import { ChevronRight, ListCollapse, RefreshCw } from "lucide-react";

import { fileIcon, folderIcon } from "./icons";

type Node = { uri: monaco.Uri; name: string; isDir: boolean };

/** Entrées masquées comme le fait VS Code par défaut (`files.exclude`). */
const HIDDEN = new Set([".git", ".svn", ".hg", ".DS_Store", "Thumbs.db"]);

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });

/**
 * Arborescence du dossier ouvert, lue via le service de fichiers de VS Code (donc l'Extension Host).
 * Les dossiers sont chargés à la demande et rechargés quand leur contenu change sur le disque.
 */
export function Explorer({
  root,
  activeKey,
  onOpen,
}: {
  root: monaco.Uri;
  activeKey: string | null;
  onOpen: (uri: monaco.Uri) => void;
}) {
  const [children, setChildren] = useState<Map<string, Node[]>>(new Map());
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set([root.toString()]));
  const [error, setError] = useState<string | null>(null);
  const loaded = useRef(new Map<string, monaco.Uri>());
  // Une surveillance non récursive par dossier chargé : la surveillance récursive ne remonte
  // aucun événement via le serveur REH (constaté sous Windows), la non récursive fonctionne.
  const watchers = useRef(new Map<string, { dispose(): void }>());

  const load = useCallback(async (dir: monaco.Uri) => {
    const files = await getService(IFileService);
    const key = dir.toString();
    if (!watchers.current.has(key)) {
      watchers.current.set(key, files.watch(dir as never, { recursive: false, excludes: [] }));
    }
    try {
      const stat = await files.resolve(dir);
      const nodes = (stat.children ?? [])
        .filter((c) => !HIDDEN.has(c.name))
        .map((c) => ({ uri: c.resource as unknown as monaco.Uri, name: c.name, isDir: c.isDirectory }))
        .sort((a, b) => Number(b.isDir) - Number(a.isDir) || collator.compare(a.name, b.name));
      loaded.current.set(dir.toString(), dir);
      setChildren((m) => new Map(m).set(dir.toString(), nodes));
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  // Racine + rechargement des dossiers modifiés sur le disque (création, suppression, renommage).
  useEffect(() => {
    let disposed = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const subs: { dispose(): void }[] = [];
    const watched = watchers.current;
    void load(root);
    void getService(IFileService).then((files) => {
      if (disposed) return;
      subs.push(
        files.onDidFilesChange((e) => {
          const stale = [...loaded.current.values()].filter((dir) => e.affects(dir as never));
          if (stale.length === 0) return;
          clearTimeout(timer);
          timer = setTimeout(() => stale.forEach((dir) => void load(dir)), 150);
        }),
      );
    });
    return () => {
      disposed = true;
      clearTimeout(timer);
      subs.forEach((s) => s.dispose());
      watched.forEach((w) => w.dispose());
      watched.clear();
    };
  }, [root, load]);

  const toggle = (node: Node) => {
    const key = node.uri.toString();
    setExpanded((s) => {
      const next = new Set(s);
      if (next.has(key)) next.delete(key);
      else {
        next.add(key);
        if (!children.has(key)) void load(node.uri);
      }
      return next;
    });
  };

  const refresh = () => [...loaded.current.values()].forEach((dir) => void load(dir));
  const rootKey = root.toString();
  const rootOpen = expanded.has(rootKey);
  const rootName = decodeURIComponent(root.path.replace(/\/$/, "").split("/").pop() ?? "") || root.path;

  const renderLevel = (dir: monaco.Uri) => {
    const nodes = children.get(dir.toString());
    if (!nodes) return <p className="h-[22px] pl-gutter-lg leading-[22px] text-ink-500">…</p>;
    if (nodes.length === 0) return <p className="h-[22px] pl-gutter-lg leading-[22px] text-ink-500 italic">vide</p>;
    return (
      <ul role="group">
        {nodes.map((node) => {
          const key = node.uri.toString();
          const open = expanded.has(key);
          return (
            <li key={key} role="treeitem" aria-expanded={node.isDir ? open : undefined} aria-selected={key === activeKey}>
              <button
                type="button"
                title={node.uri.path}
                onClick={() => (node.isDir ? toggle(node) : onOpen(node.uri))}
                className={`flex h-[22px] w-full items-center gap-1.5 pr-gutter-sm pl-1 text-left outline-none focus-visible:ring-1 focus-visible:ring-signal-400/60 focus-visible:ring-inset ${
                  key === activeKey ? "bg-ink-800 text-ink-100" : "text-ink-300 hover:bg-ink-850 hover:text-ink-100"
                }`}
              >
                {node.isDir ? (
                  <ChevronRight
                    className={`size-4 shrink-0 text-ink-500 transition-transform duration-100 ${open ? "rotate-90" : ""}`}
                    aria-hidden
                  />
                ) : (
                  <span className="w-4 shrink-0" aria-hidden />
                )}
                <img
                  src={node.isDir ? folderIcon(node.name, open) : fileIcon(node.name)}
                  alt=""
                  draggable={false}
                  className="size-4 shrink-0"
                />
                <span className="truncate">{node.name}</span>
              </button>
              {node.isDir && open && <div className="ml-[11px] border-l border-ink-800/80 hover:border-ink-600">{renderLevel(node.uri)}</div>}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="group flex h-[22px] shrink-0 items-center pr-gutter-xs">
        <button
          type="button"
          onClick={() => setExpanded((s) => (s.has(rootKey) ? new Set() : new Set([rootKey])))}
          aria-expanded={rootOpen}
          className="flex min-w-0 flex-1 items-center gap-1 pl-1 text-left text-label-sm font-semibold tracking-wide text-ink-100 uppercase"
        >
          <ChevronRight className={`size-4 shrink-0 transition-transform duration-100 ${rootOpen ? "rotate-90" : ""}`} aria-hidden />
          <span className="truncate">{rootName}</span>
        </button>
        <span className="hidden items-center group-focus-within:flex group-hover:flex">
          <ToolButton label="Actualiser l'explorateur" onClick={refresh}>
            <RefreshCw className="size-3.5" aria-hidden />
          </ToolButton>
          <ToolButton label="Réduire les dossiers" onClick={() => setExpanded(new Set([rootKey]))}>
            <ListCollapse className="size-3.5" aria-hidden />
          </ToolButton>
        </span>
      </div>
      <nav aria-label="Explorateur" role="tree" className="min-h-0 flex-1 overflow-auto pb-gutter-sm text-[13px]">
        {error && <p className="px-gutter-md py-1 text-flare-400">{error}</p>}
        {rootOpen && renderLevel(root)}
      </nav>
    </div>
  );
}

function ToolButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex size-5 items-center justify-center rounded-sm text-ink-300 hover:bg-ink-700 hover:text-ink-100"
    >
      {children}
    </button>
  );
}
