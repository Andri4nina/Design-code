import { useCallback, useEffect, useRef, useState } from "react";
import { getService, IFileService } from "@codingame/monaco-vscode-api/services";
import type * as monaco from "monaco-editor";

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

  const renderLevel = (dir: monaco.Uri) => {
    const nodes = children.get(dir.toString());
    if (!nodes) return <p className="px-3 py-1 text-ink-500">…</p>;
    if (nodes.length === 0) return <p className="px-3 py-1 text-ink-500 italic">vide</p>;
    return (
      <ul>
        {nodes.map((node) => {
          const key = node.uri.toString();
          const open = expanded.has(key);
          return (
            <li key={key}>
              <button
                type="button"
                title={node.uri.path}
                onClick={() => (node.isDir ? toggle(node) : onOpen(node.uri))}
                className={`flex w-full items-center gap-1.5 truncate px-2 py-0.5 text-left transition-colors ${
                  key === activeKey ? "bg-ink-800 text-ink-100" : "text-ink-300 hover:bg-ink-900 hover:text-ink-100"
                }`}
              >
                <span className="w-3 shrink-0 text-ink-500" aria-hidden>
                  {node.isDir ? (open ? "▾" : "▸") : ""}
                </span>
                <span className="truncate">{node.name}</span>
              </button>
              {node.isDir && open && <div className="pl-3">{renderLevel(node.uri)}</div>}
            </li>
          );
        })}
      </ul>
    );
  };

  return (
    <nav aria-label="Explorateur" className="min-h-0 flex-1 overflow-auto py-1 font-mono text-[12px]">
      {error && <p className="px-3 py-1 text-flare-400">{error}</p>}
      {renderLevel(root)}
    </nav>
  );
}
