import { useEffect, useRef, useState } from "react";
import { getService, ISearchService } from "@codingame/monaco-vscode-api/services";
import { CancellationTokenSource } from "@codingame/monaco-vscode-api/vscode/vs/base/common/cancellation";
import { QueryType } from "@codingame/monaco-vscode-api/vscode/vs/workbench/services/search/common/search";
import type * as monaco from "monaco-editor";

import type { OpenOptions } from "../../editor/tabs";

type Match = { line: number; column: number; endLine: number; endColumn: number; before: string; hit: string; after: string };
type FileResult = { uri: monaco.Uri; name: string; dir: string; matches: Match[] };

const MAX_RESULTS = 2000;
/** Toujours exclus, en plus des fichiers ignorés par .gitignore (ripgrep). */
const EXCLUDE = { "**/node_modules": true, "**/.git": true };

/**
 * Recherche dans les fichiers du dossier ouvert : ripgrep, exécuté par l'Extension Host
 * via le service de recherche de VS Code. Respecte le .gitignore.
 */
export function SearchPanel({
  root,
  onOpen,
  focusSignal,
}: {
  root: monaco.Uri;
  onOpen: (uri: monaco.Uri, options: OpenOptions) => void;
  /** Change à chaque demande de focus (Ctrl+Maj+F). */
  focusSignal: number;
}) {
  const [query, setQuery] = useState("");
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [wholeWord, setWholeWord] = useState(false);
  const [regex, setRegex] = useState(false);
  const [results, setResults] = useState<FileResult[]>([]);
  const [status, setStatus] = useState<{ busy: boolean; limitHit: boolean; error: string | null }>({
    busy: false,
    limitHit: false,
    error: null,
  });
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    input.current?.focus();
    input.current?.select();
  }, [focusSignal]);

  useEffect(() => {
    if (!query) {
      setResults([]);
      setStatus({ busy: false, limitHit: false, error: null });
      return;
    }
    const cts = new CancellationTokenSource();
    const timer = setTimeout(async () => {
      setStatus((s) => ({ ...s, busy: true, error: null }));
      try {
        const search = await getService(ISearchService);
        const res = await search.textSearch(
          {
            type: QueryType.Text,
            folderQueries: [{ folder: root as never, excludePattern: [{ pattern: EXCLUDE }] }],
            contentPattern: { pattern: query, isRegExp: regex, isCaseSensitive: caseSensitive, isWordMatch: wholeWord },
            maxResults: MAX_RESULTS,
            previewOptions: { matchLines: 1, charsPerLine: 200 },
          },
          cts.token,
        );
        if (cts.token.isCancellationRequested) return;
        const rootPath = root.path.endsWith("/") ? root.path : `${root.path}/`;
        setResults(
          res.results
            .map((file) => {
              const path = file.resource.path;
              const rel = path.startsWith(rootPath) ? path.slice(rootPath.length) : path;
              const cut = rel.lastIndexOf("/");
              const matches: Match[] = [];
              for (const m of file.results ?? []) {
                if (!("previewText" in m)) continue;
                for (const r of m.rangeLocations) {
                  const text = m.previewText.split("\n")[r.preview.startLineNumber] ?? m.previewText;
                  const end = r.preview.endLineNumber === r.preview.startLineNumber ? r.preview.endColumn : text.length;
                  matches.push({
                    line: r.source.startLineNumber + 1,
                    column: r.source.startColumn + 1,
                    endLine: r.source.endLineNumber + 1,
                    endColumn: r.source.endColumn + 1,
                    before: text.slice(0, r.preview.startColumn).trimStart(),
                    hit: text.slice(r.preview.startColumn, end),
                    after: text.slice(end).trimEnd(),
                  });
                }
              }
              return {
                uri: file.resource as unknown as monaco.Uri,
                name: rel.slice(cut + 1),
                dir: cut >= 0 ? rel.slice(0, cut) : "",
                matches,
              };
            })
            .filter((f) => f.matches.length > 0)
            .sort((a, b) => `${a.dir}/${a.name}`.localeCompare(`${b.dir}/${b.name}`)),
        );
        setStatus({ busy: false, limitHit: Boolean(res.limitHit), error: null });
      } catch (e) {
        if (cts.token.isCancellationRequested) return;
        setResults([]);
        setStatus({ busy: false, limitHit: false, error: e instanceof Error ? e.message : String(e) });
      }
    }, 250);
    return () => {
      clearTimeout(timer);
      cts.cancel();
      cts.dispose();
    };
  }, [query, caseSensitive, wholeWord, regex, root]);

  const total = results.reduce((n, f) => n + f.matches.length, 0);

  const toggle = (label: string, value: boolean, set: (v: boolean) => void, text: string) => (
    <button
      type="button"
      title={label}
      aria-pressed={value}
      onClick={() => set(!value)}
      className={`rounded px-1.5 py-0.5 font-mono text-[11px] ${
        value ? "bg-signal-400/20 text-signal-400" : "text-ink-500 hover:text-ink-300"
      }`}
    >
      {text}
    </button>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex flex-col gap-1.5 border-b border-ink-800 p-2">
        <input
          ref={input}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Rechercher"
          aria-label="Texte à rechercher"
          spellCheck={false}
          className="w-full rounded border border-ink-700 bg-ink-900 px-2 py-1 font-mono text-xs text-ink-100 outline-none placeholder:text-ink-500 focus:border-signal-400/60"
        />
        <div className="flex items-center gap-1">
          {toggle("Respecter la casse", caseSensitive, setCaseSensitive, "Aa")}
          {toggle("Mot entier", wholeWord, setWholeWord, "ab")}
          {toggle("Expression régulière", regex, setRegex, ".*")}
          <span className="ml-auto font-mono text-[10px] text-ink-500">
            {status.busy ? "recherche…" : query ? `${total} résultat${total > 1 ? "s" : ""} · ${results.length} fichier${results.length > 1 ? "s" : ""}` : ""}
          </span>
        </div>
        {status.limitHit && (
          <p className="text-[11px] text-flare-400">Plus de {MAX_RESULTS} résultats : affinez la recherche.</p>
        )}
        {status.error && <p className="text-[11px] break-words text-flare-400">{status.error}</p>}
      </div>
      <ul className="min-h-0 flex-1 overflow-auto py-1 font-mono text-[12px]">
        {results.map((f) => {
          const key = f.uri.toString();
          const closed = collapsed.has(key);
          return (
            <li key={key}>
              <button
                type="button"
                onClick={() =>
                  setCollapsed((s) => {
                    const n = new Set(s);
                    if (n.has(key)) n.delete(key);
                    else n.add(key);
                    return n;
                  })
                }
                className="flex w-full items-center gap-1.5 px-2 py-0.5 text-left text-ink-100 hover:bg-ink-900"
              >
                <span className="w-3 shrink-0 text-ink-500" aria-hidden>
                  {closed ? "▸" : "▾"}
                </span>
                <span className="truncate">{f.name}</span>
                <span className="truncate text-[10px] text-ink-500">{f.dir}</span>
                <span className="ml-auto shrink-0 rounded bg-ink-800 px-1.5 text-[10px] text-ink-300">{f.matches.length}</span>
              </button>
              {!closed && (
                <ul>
                  {f.matches.map((m, i) => (
                    <li key={i}>
                      <button
                        type="button"
                        title={`ligne ${m.line}`}
                        onClick={() =>
                          onOpen(f.uri, {
                            selection: {
                              startLineNumber: m.line,
                              startColumn: m.column,
                              endLineNumber: m.endLine,
                              endColumn: m.endColumn,
                            },
                          })
                        }
                        className="flex w-full gap-2 truncate py-0.5 pr-2 pl-7 text-left text-ink-300 hover:bg-ink-900"
                      >
                        <span className="shrink-0 text-ink-500">{m.line}</span>
                        <span className="truncate">
                          {m.before}
                          <mark className="rounded-sm bg-flare-400/30 text-ink-100">{m.hit}</mark>
                          {m.after}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}
