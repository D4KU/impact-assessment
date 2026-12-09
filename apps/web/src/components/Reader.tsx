import { ExternalLink } from "lucide-react";
import type { ReactNode } from "react";
import { useApp, useHighlights, useNode, useRegulations, useToc } from "../hooks";
import { Empty, Spinner } from "./ui";

/** The article as published on EUR-Lex. Read-only. */
export function Reader() {
  const app = useApp();
  const node = useNode(app.nodeId);
  const toc = useToc(app.regId).data ?? [];
  const reg = useRegulations().data?.find((r) => r.id === app.regId);
  const hl = useHighlights(app.nodeId).data;

  if (!app.nodeId) {
    return (
      <div className="p-8">
        <Empty title={reg ? reg.title : "Select a regulation"}>
          Pick an article in the table of contents. Its text appears here{app.tab === "verdict" ? ", and its final verdict on the right." : "."}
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
      {hl && hl.quotes.length > 0 && (
        <div className="mt-4 flex items-center gap-1.5 text-[12px] text-ink-2">
          <mark className="rounded-sm bg-[#fdf1b8] px-1">highlighted</mark>
          <span>what {hl.model ? <b className="font-medium">{hl.model}</b> : "the model"} based its company check on</span>
        </div>
      )}
      <div className="article-text mt-5">{highlight(n.text, hl?.quotes ?? [])}</div>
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

/**
 * Marks every passage of the text a quote matches. A model may change spacing or case while copying,
 * so whitespace and case are ignored; quotes that are not in the text are skipped.
 */
function highlight(text: string, quotes: string[]): ReactNode {
  const ranges: Array<[number, number]> = [];
  for (const q of quotes) {
    const words = q.trim().split(/\s+/).filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
    if (!words.length) continue;
    const m = new RegExp(words.join("\\s+"), "i").exec(text);
    if (m) ranges.push([m.index, m.index + m[0].length]);
  }
  if (!ranges.length) return text;
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1]);
    else merged.push([...r]);
  }
  const out: ReactNode[] = [];
  let at = 0;
  merged.forEach(([a, b], k) => {
    if (a > at) out.push(text.slice(at, a));
    out.push(<mark key={k}>{text.slice(a, b)}</mark>);
    at = b;
  });
  if (at < text.length) out.push(text.slice(at));
  return out;
}
