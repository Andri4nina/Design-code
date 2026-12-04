import { memo, useState } from "react";
import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { Check, Copy } from "lucide-react";

import { openExternal } from "../../app/actions";

/** Bloc de code avec bouton « Copier ». */
function CodeBlock({ code, lang }: { code: string; lang?: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="group relative my-gutter-sm overflow-hidden rounded border border-ink-800 bg-ink-950">
      <div className="flex items-center justify-between border-b border-ink-800 px-gutter-sm py-0.5 font-mono text-code-sm text-ink-500">
        <span>{lang ?? "code"}</span>
        <button
          type="button"
          aria-label="Copier le code"
          title="Copier"
          onClick={() => {
            void navigator.clipboard.writeText(code).then(() => {
              setCopied(true);
              setTimeout(() => setCopied(false), 1200);
            });
          }}
          className="inline-flex items-center gap-1 rounded-sm px-1 hover:text-ink-100"
        >
          {copied ? <Check className="size-3 text-signal-400" aria-hidden /> : <Copy className="size-3" aria-hidden />}
          {copied ? "Copié" : "Copier"}
        </button>
      </div>
      <pre className="overflow-x-auto px-gutter-sm py-gutter-xs font-mono text-code-sm text-ink-100">
        <code>{code}</code>
      </pre>
    </div>
  );
}

const components: Components = {
  p: ({ children }) => <p className="my-gutter-xs">{children}</p>,
  a: ({ href, children }) => (
    <a
      href={href}
      onClick={(e) => {
        e.preventDefault();
        if (href) void openExternal(href);
      }}
      className="text-signal-400 underline underline-offset-2 hover:text-signal-300"
    >
      {children}
    </a>
  ),
  ul: ({ children }) => <ul className="my-gutter-xs list-disc space-y-0.5 pl-gutter-lg">{children}</ul>,
  ol: ({ children }) => <ol className="my-gutter-xs list-decimal space-y-0.5 pl-gutter-lg">{children}</ol>,
  h1: ({ children }) => <h3 className="mt-gutter-md mb-gutter-xs text-title-sm">{children}</h3>,
  h2: ({ children }) => <h3 className="mt-gutter-md mb-gutter-xs text-title-sm">{children}</h3>,
  h3: ({ children }) => <h4 className="mt-gutter-sm mb-gutter-xs text-label-md">{children}</h4>,
  blockquote: ({ children }) => (
    <blockquote className="my-gutter-xs border-l-2 border-ink-600 pl-gutter-sm text-ink-300">{children}</blockquote>
  ),
  table: ({ children }) => (
    <div className="my-gutter-sm overflow-x-auto">
      <table className="w-full border-collapse text-body-sm">{children}</table>
    </div>
  ),
  th: ({ children }) => <th className="border border-ink-800 bg-ink-850 px-gutter-xs py-0.5 text-left">{children}</th>,
  td: ({ children }) => <td className="border border-ink-800 px-gutter-xs py-0.5">{children}</td>,
  pre: ({ children }) => <>{children}</>,
  code: ({ className, children }) => {
    const text = String(children ?? "");
    const lang = /language-(\S+)/.exec(className ?? "")?.[1];
    if (lang || text.includes("\n")) return <CodeBlock code={text.replace(/\n$/, "")} lang={lang} />;
    return <code className="rounded-sm bg-ink-800 px-1 font-mono text-code-sm text-ink-100">{children}</code>;
  },
};

/** Rendu Markdown des réponses (sans HTML brut). */
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  return (
    <div className="min-w-0 text-body-md break-words text-ink-100">
      <ReactMarkdown remarkPlugins={[remarkGfm]} components={components}>
        {text}
      </ReactMarkdown>
    </div>
  );
});
