import { useEffect, useMemo, useState } from "react";
import { Check, ChevronDown, ChevronRight, PanelLeftClose, PanelLeftOpen, Pencil, RefreshCw } from "lucide-react";
import type { ArticleStatus, Letter, TocNode } from "../api";
import { useApp, useRegulations, useStatus, useToc } from "../hooks";
import { cx } from "./ui";

const LETTER_CLS: Record<Letter, string> = {
  A: "bg-ink text-white border-ink",
  NA: "bg-transparent text-ink-3 border-line",
  "?": "bg-lav text-ink border-lav",
  "-": "bg-transparent text-ink-3 border-transparent",
};
export function LetterBadge({ letter }: { letter: Letter }) {
  return <span className={cx("mono inline-flex h-[17px] min-w-[24px] items-center justify-center rounded-[4px] border px-1 text-[10px]", LETTER_CLS[letter])}>{letter === "-" ? "·" : letter}</span>;
}

/** Left column: the regulation library, and under the selected regulation its table of contents with verdicts. */
export function Library({ onCollapse, onSelectArticle }: { onCollapse: () => void; onSelectArticle: (id: string) => void }) {
  const app = useApp();
  const regs = useRegulations().data ?? [];
  const toc = useToc(app.regId).data ?? [];
  const status = useStatus(app.regId).data;
  const [filter, setFilter] = useState<Letter | "open" | null>(null);
  const [closed, setClosed] = useState<Set<string>>(new Set());

  const children = useMemo(() => {
    const m = new Map<string | null, TocNode[]>();
    for (const n of toc) m.set(n.parentId, [...(m.get(n.parentId) ?? []), n]);
    return m;
  }, [toc]);
  const st = (id: string): ArticleStatus | undefined => status?.articles[id];
  const leavesOf = (n: TocNode): TocNode[] => (n.kind === "article" || n.kind === "annex" ? [n] : (children.get(n.id) ?? []).flatMap(leavesOf));
  const passes = (n: TocNode) => {
    if (!filter) return true;
    const s = st(n.id);
    if (filter === "open") return !!s && !s.verified && s.letter !== "-";
    return (s?.letter ?? "-") === filter;
  };
  // collapse all chapters when another regulation is opened
  useEffect(() => { setClosed(new Set(toc.filter((n) => n.kind === "chapter").map((n) => n.id))); }, [app.regId, toc.length]);
  // keep the selected article visible
  useEffect(() => {
    if (!app.nodeId) return;
    const open = new Set(closed);
    let cur = toc.find((n) => n.id === app.nodeId);
    let changed = false;
    while (cur?.parentId) { if (open.delete(cur.parentId)) changed = true; cur = toc.find((n) => n.id === cur!.parentId); }
    if (changed) setClosed(open);
  }, [app.nodeId]);

  const rollup = (n: TocNode) => {
    const leaves = leavesOf(n);
    const letters = leaves.map((l) => st(l.id)?.letter ?? "-");
    if (letters.every((l) => l === "-")) return null;
    const a = letters.filter((l) => l === "A").length, q = letters.filter((l) => l === "?").length;
    if (!a && !q && letters.every((l) => l === "NA")) return <span className="mono text-[10px] text-ink-3">NA</span>;
    return <span className="mono text-[10px] text-ink-2">{a}/{leaves.length}{q ? ` · ${q}?` : ""}</span>;
  };

  const row = (n: TocNode, depth: number) => {
    const isLeaf = n.kind === "article" || n.kind === "annex";
    if (isLeaf) {
      if (!passes(n)) return null;
      const s = st(n.id);
      const active = app.nodeId === n.id;
      return (
        <button key={n.id} onClick={() => onSelectArticle(n.id)} title={`${n.label} ${n.title}`}
          className={cx("flex w-full items-center gap-2 py-[3px] pr-2 text-left text-[12.5px] hover:bg-panel-2", active && "bg-lav-soft hover:bg-lav-soft", s?.letter === "NA" && !active && "text-ink-3")}
          style={{ paddingLeft: 12 + depth * 12 }}>
          <span className="w-[62px] shrink-0 whitespace-nowrap">{n.label.replace("Article", "Art.")}</span>
          <span className="min-w-0 flex-1 truncate">{n.title}</span>
          {s?.edited && <span className="shrink-0 text-ink-2" title="A person edited the verdict text last: runs over the whole regulation skip this article"><Pencil size={10} /></span>}
          {s?.stale && <RefreshCw size={10} className="shrink-0 text-warn" />}
          {s?.question && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-lav" title="Open question" />}
          {s?.verified && <Check size={12} className="shrink-0 text-ink" />}
          <LetterBadge letter={s?.letter ?? "-"} />
        </button>
      );
    }
    const kids = children.get(n.id) ?? [];
    if (filter && !leavesOf(n).some(passes)) return null;
    const isClosed = closed.has(n.id) && !filter;
    return (
      <div key={n.id}>
        <button onClick={() => { const c = new Set(closed); c.has(n.id) ? c.delete(n.id) : c.add(n.id); setClosed(c); }}
          className="flex w-full items-center gap-1 py-1 pr-2 text-left hover:bg-panel-2" style={{ paddingLeft: 6 + depth * 12 }} title={`${n.label} ${n.title}`}>
          {isClosed ? <ChevronRight size={13} className="shrink-0 text-ink-2" /> : <ChevronDown size={13} className="shrink-0 text-ink-2" />}
          <span className="eyebrow shrink-0 !text-ink">{n.label.replace("CHAPTER", "Ch.").replace("SECTION", "Sec.")}</span>
          <span className="min-w-0 flex-1 truncate text-[11.5px] text-ink-2">{n.title.charAt(0) + n.title.slice(1).toLowerCase()}</span>
          {rollup(n)}
        </button>
        {!isClosed && kids.map((k) => row(k, depth + 1))}
      </div>
    );
  };

  const c = status?.counts;
  const counter = (key: Letter | "open", label: string, n: number) => (
    <button onClick={() => setFilter(filter === key ? null : key)} className={cx("flex min-w-0 flex-col items-start overflow-hidden rounded-[6px] border px-2 py-1", filter === key ? "border-ink bg-paper" : "border-transparent hover:bg-panel-2")}>
      <span className="text-[15px] leading-tight">{n}</span>
      <span className="eyebrow w-full truncate !text-[9.5px]">{label}</span>
    </button>
  );

  return (
    <>
      <div className="border-b border-line px-3 pb-2 pt-3">
        <div className="flex items-center justify-between pb-1.5">
          <span className="eyebrow">Regulations</span>
          <button className="-my-1 rounded p-1 text-ink-2 hover:bg-panel-2 hover:text-ink" title="Collapse the table of contents" aria-label="Collapse the table of contents" onClick={onCollapse}>
            <PanelLeftClose size={14} />
          </button>
        </div>
        {regs.map((r) => (
          <button key={r.id} onClick={() => app.setRegId(r.id)} className={cx("mb-1 flex w-full items-center gap-2 rounded-[6px] border px-2.5 py-1.5 text-left", r.id === app.regId ? "border-ink bg-paper" : "border-transparent hover:bg-panel-2")}>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px]">{r.shortTitle}</span>
              <span className="mono block text-[10.5px] text-ink-2">{r.celex} · {r.articles} articles · {r.annexes} annexes</span>
            </span>
            {r.run?.status === "running" && <span className="pulse h-2 w-2 rounded-full bg-pink" />}
            {r.run?.status === "done" && <Check size={13} className="text-ink-2" />}
          </button>
        ))}
      </div>
      <div className="flex items-center justify-between px-3 pb-1 pt-2.5">
        <span className="eyebrow">Table of contents</span>
        <span className="flex items-center gap-2">
          {filter && <button className="text-[11.5px] text-ink-2 underline" onClick={() => setFilter(null)}>Clear filter</button>}
        </span>
      </div>
      <div className="scroll min-h-0 flex-1 pb-2">{(children.get(null) ?? []).map((n) => row(n, 0))}</div>
      {c && (
        <div className="border-t border-line p-2">
          <div className="grid grid-cols-2 gap-1">
            {counter("A", "Applies", c.A)}
            {counter("NA", "Not appl.", c.NA)}
            {counter("?", "Needs info", c.Q)}
            {counter("-", "Unchecked", c.none)}
          </div>
          <button onClick={() => setFilter(filter === "open" ? null : "open")} className={cx("mt-1 flex w-full items-center gap-2 rounded-[6px] border px-2 py-1 text-[12px]", filter === "open" ? "border-ink bg-paper" : "border-transparent hover:bg-panel-2")}>
            <span className="h-1 flex-1 overflow-hidden rounded-full bg-panel-2"><span className="block h-full bg-ink" style={{ width: `${c.total ? (100 * c.verified) / c.total : 0}%` }} /></span>
            <span className="text-ink-2">Verified {c.verified} of {c.total}</span>
          </button>
        </div>
      )}
    </>
  );
}

/** A collapsed column: a thin strip with the column's name and a button that expands it again. */
export function CollapsedStrip({ label, onExpand, className }: { label: string; onExpand: () => void; className?: string }) {
  return (
    <button onClick={onExpand} title={`Show the ${label.toLowerCase()}`} aria-label={`Show the ${label.toLowerCase()}`}
      className={cx("group flex w-9 shrink-0 flex-col items-center gap-3 border-r border-line pt-3 text-ink-2 hover:bg-panel-2 hover:text-ink", className)}>
      <PanelLeftOpen size={15} />
      <span className="eyebrow whitespace-nowrap group-hover:!text-ink" style={{ writingMode: "vertical-rl" }}>{label}</span>
    </button>
  );
}
