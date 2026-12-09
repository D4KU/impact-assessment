import { ExternalLink } from "lucide-react";
import { useApp, useNode, useRegulations, useToc } from "../hooks";
import { Empty, Spinner } from "./ui";

/** The article as published on EUR-Lex. Read-only. */
export function Reader() {
  const app = useApp();
  const node = useNode(app.nodeId);
  const toc = useToc(app.regId).data ?? [];
  const reg = useRegulations().data?.find((r) => r.id === app.regId);

  if (!app.nodeId) {
    return (
      <div className="p-8">
        <Empty title={reg ? reg.title : "Select a regulation"}>
          Pick an article in the table of contents. Its text appears here{app.tab === "org" ? "." : app.tab === "verdict" ? ", and its final verdict on the right." : ", and the check for it on the right."}
        </Empty>
      </div>
    );
  }
  if (!node.data) return <div className="p-8"><Spinner /></div>;
  const n = node.data;
  const path: string[] = [];
  let p = toc.find((t) => t.id === n.parentId);
  while (p) { path.unshift(`${p.label} · ${p.title}`); p = toc.find((t) => t.id === p!.parentId); }
  const articles = toc.filter((t) => t.kind === "article" || t.kind === "annex");
  const i = articles.findIndex((t) => t.id === n.id);

  return (
    <article className="mx-auto max-w-[720px] px-8 py-6">
      <div className="eyebrow">{path.join("  ›  ")}</div>
      <h1 className="mt-2 text-[24px] leading-tight">{n.label}</h1>
      <div className="mt-0.5 text-[17px] text-ink-2">{n.title}</div>
      <div className="article-text mt-5">{n.text}</div>
      <div className="mt-8 flex items-center justify-between border-t border-line pt-3 text-[12.5px] text-ink-2">
        <span className="flex gap-3">
          {i > 0 && <button className="underline hover:text-ink" onClick={() => app.setNodeId(articles[i - 1].id)}>‹ {articles[i - 1].label}</button>}
          {i < articles.length - 1 && <button className="underline hover:text-ink" onClick={() => app.setNodeId(articles[i + 1].id)}>{articles[i + 1].label} ›</button>}
        </span>
        {reg && <a className="inline-flex items-center gap-1 underline hover:text-ink" href={reg.sourceUrl} target="_blank" rel="noreferrer">Source: EUR-Lex <ExternalLink size={12} /></a>}
      </div>
    </article>
  );
}
