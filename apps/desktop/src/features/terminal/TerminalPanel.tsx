import { useCallback, useEffect, useRef, useState } from "react";
import { getService } from "@codingame/monaco-vscode-api/services";
import { TerminalLocation } from "@codingame/monaco-vscode-api/vscode/vs/platform/terminal/common/terminal";
import { ITerminalService } from "@codingame/monaco-vscode-terminal-service-override";
import type * as monaco from "monaco-editor";

type TerminalService = Awaited<ReturnType<typeof getTerminalService>>;
type Instance = TerminalService["instances"][number];

const getTerminalService = () => getService(ITerminalService);

/**
 * Terminaux intégrés. Le shell tourne sur la machine, lancé par le serveur REH (pty host) ;
 * l'affichage est le terminal de VS Code (xterm.js), monté dans un élément par instance.
 * Les terminaux créés par les extensions apparaissent aussi ici.
 */
export function TerminalPanel({
  root,
  visible,
  onError,
}: {
  root: monaco.Uri;
  visible: boolean;
  onError: (message: string) => void;
}) {
  const [list, setList] = useState<{ id: number; title: string }[]>([]);
  const [active, setActive] = useState<number | null>(null);
  const instances = useRef(new Map<number, Instance>());
  const hosts = useRef(new Map<number, HTMLDivElement>());
  const attached = useRef(new Set<number>());

  const sync = useCallback(() => {
    setList([...instances.current.values()].map((i) => ({ id: i.instanceId, title: i.title || "terminal" })));
  }, []);

  // Suivi des instances (créées ici ou par une extension)
  useEffect(() => {
    let disposed = false;
    const subs: { dispose(): void }[] = [];
    void getTerminalService().then((ts) => {
      if (disposed) return;
      const track = (inst: Instance) => {
        if (instances.current.has(inst.instanceId)) return;
        instances.current.set(inst.instanceId, inst);
        subs.push(
          inst.onDisposed(() => {
            instances.current.delete(inst.instanceId);
            attached.current.delete(inst.instanceId);
            setActive((a) => (a === inst.instanceId ? ([...instances.current.keys()].pop() ?? null) : a));
            sync();
          }),
        );
        setActive(inst.instanceId);
        sync();
      };
      ts.instances.forEach(track);
      subs.push(ts.onDidCreateInstance(track), ts.onAnyInstanceTitleChange(sync));
    });
    return () => {
      disposed = true;
      subs.forEach((s) => s.dispose());
    };
  }, [sync]);

  const create = useCallback(async () => {
    try {
      const ts = await getTerminalService();
      await ts.createTerminal({ cwd: root as never, location: TerminalLocation.Panel });
    } catch (e) {
      onError(`Terminal : ${e instanceof Error ? e.message : String(e)}`);
    }
  }, [root, onError]);

  // Premier affichage du panneau sans terminal : en ouvrir un.
  const opened = useRef(false);
  useEffect(() => {
    if (visible && !opened.current && instances.current.size === 0) {
      opened.current = true;
      void create();
    }
  }, [visible, create]);

  // Montage de l'instance active dans son élément + adaptation à la taille du panneau
  useEffect(() => {
    if (!visible || active === null) return;
    const inst = instances.current.get(active);
    const host = hosts.current.get(active);
    if (!inst || !host) return;
    if (!attached.current.has(active)) {
      inst.attachToElement(host);
      attached.current.add(active);
    }
    inst.setVisible(true);
    const fit = () => {
      if (host.clientWidth > 0 && host.clientHeight > 0) {
        inst.layout({ width: host.clientWidth, height: host.clientHeight });
      }
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(host);
    void inst.focusWhenReady();
    return () => {
      ro.disconnect();
      inst.setVisible(false);
    };
  }, [visible, active, list]);

  return (
    <section aria-label="Terminal" className="flex h-full min-h-0 flex-col">
      <div className="flex h-8 shrink-0 items-center gap-1 border-b border-ink-800 px-2">
        <span className="px-2 font-mono text-[11px] tracking-[0.2em] text-ink-500">TERMINAL</span>
        {list.map((t) => (
          <span
            key={t.id}
            className={`flex items-center rounded font-mono text-[11px] ${
              t.id === active ? "bg-ink-800 text-ink-100" : "text-ink-500 hover:text-ink-300"
            }`}
          >
            <button type="button" onClick={() => setActive(t.id)} className="py-0.5 pl-2">
              {t.title}
            </button>
            <button
              type="button"
              aria-label={`Fermer ${t.title}`}
              onClick={() => instances.current.get(t.id)?.dispose()}
              className="px-1.5 text-ink-500 hover:text-ink-100"
            >
              ×
            </button>
          </span>
        ))}
        <button
          type="button"
          onClick={() => void create()}
          title="Nouveau terminal"
          className="rounded px-2 py-0.5 font-mono text-xs text-ink-500 hover:bg-ink-800 hover:text-ink-100"
        >
          +
        </button>
      </div>
      <div className="relative min-h-0 flex-1 bg-ink-950 px-2 pt-1">
        {list.map((t) => (
          <div
            key={t.id}
            ref={(el) => {
              if (el) hosts.current.set(t.id, el);
              else hosts.current.delete(t.id);
            }}
            className={`absolute inset-0 ${t.id === active ? "" : "hidden"}`}
          />
        ))}
        {list.length === 0 && (
          <p className="flex h-full items-center justify-center text-xs text-ink-500">Aucun terminal ouvert.</p>
        )}
      </div>
    </section>
  );
}
