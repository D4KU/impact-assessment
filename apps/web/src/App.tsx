import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, Cpu, PanelLeftClose } from "lucide-react";
import { useApp, useMe, useMeta, useRegulations, useStatus, useToc, type Tab } from "./hooks";
import { cx } from "./components/ui";
import { CollapsedStrip, LetterBadge, Library } from "./components/Library";
import { Reader } from "./components/Reader";
import { OrgTab } from "./components/OrgTab";
import { VerdictTab } from "./components/VerdictTab";
import { HandoffTab } from "./components/HandoffTab";
import { ModelDrawer } from "./components/ModelDrawer";
import { ResizeHandle } from "./components/ResizeHandle";
import { useQueryClient } from "@tanstack/react-query";

/** A number kept in localStorage, so a chosen column width survives a reload. */
function useStoredNumber(key: string, initial: number) {
  const [v, setV] = useState(() => {
    try { const n = Number(localStorage.getItem(key)); return n > 0 ? n : initial; } catch { return initial; }
  });
  const set = (n: number) => { setV(n); try { localStorage.setItem(key, String(n)); } catch { /* storage unavailable: the width just is not kept */ } };
  return [v, set] as const;
}

/** A flag kept in localStorage, like the column widths. */
function useStoredFlag(key: string, initial: boolean) {
  const [v, setV] = useState(() => {
    try { const s = localStorage.getItem(key); return s === null ? initial : s === "1"; } catch { return initial; }
  });
  const set = (b: boolean) => { setV(b); try { localStorage.setItem(key, b ? "1" : "0"); } catch { /* not kept */ } };
  return [v, set] as const;
}

export function App() {
  const app = useApp();
  const [modelOpen, setModelOpen] = useState(false);
  const [libW, setLibW] = useStoredNumber("hlia.libraryWidth", 300);
  const [rightW, setRightW] = useStoredNumber("hlia.rightWidth", 600);
  const [libCollapsed, setLibCollapsed] = useStoredFlag("hlia.libraryCollapsed", false);
  const me = useMe().data;
  const owner = !!me && !me.lead;
  // a function owner has no Organisation tab: they start on the verdicts
  const tab: Tab = owner && app.tab === "org" ? "verdict" : app.tab;
  // the article text stays in place on every tab, so the layout does not jump when switching tabs
  const showReader = app.readerOpen;
  // a run raises questions while nobody clicks anything: fetch them again when it starts, pauses or ends
  const qc = useQueryClient();
  const runState = useStatus(app.regId).data?.run?.status;
  // and its articles get their proposals: fetch the verdict texts again too
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: ["questions", app.regId] });
    void qc.invalidateQueries({ queryKey: ["verdict-text"] });
    void qc.invalidateQueries({ queryKey: ["highlights"] });
  }, [runState, app.regId, qc]);

  const selectArticle = (id: string) => {
    app.setNodeId(id);
    // The Check tab keeps its article text as it is: collapsed stays collapsed until it is expanded.
    // Organisation and Hand-off open it, as a click there is a request to read the article.
    if (tab === "org" || tab === "handoff") app.setReaderOpen(true);
  };
  const libWidth = libCollapsed ? 36 : libW;

  return (
    <div className="flex h-full flex-col">
      <TopBar onModel={() => setModelOpen(true)} tab={tab} owner={owner} />
      <ArticleBar onSelect={selectArticle} onShow={() => app.setReaderOpen(true)} onToggleReader={() => app.setReaderOpen(!app.readerOpen)} />
      <div className="flex min-h-0 flex-1">
        {libCollapsed ? <CollapsedStrip label="Contents" onExpand={() => setLibCollapsed(false)} className="bg-panel" /> : (
          <>
            <aside style={{ width: libW }} className="flex max-w-[40vw] shrink-0 flex-col border-r border-line bg-panel">
              <Library onCollapse={() => setLibCollapsed(true)} onSelectArticle={selectArticle} />
            </aside>
            <ResizeHandle value={libW} onChange={setLibW} min={200} max={() => Math.max(200, Math.min(520, window.innerWidth - (showReader ? rightW + 260 : 340)))} defaultValue={300} />
          </>
        )}
        {showReader ? (
          <>
            <main className="scroll relative min-w-[260px] flex-1 border-r border-line">
              <div className="sticky top-0 z-10 flex h-0 justify-end">
                <button className="m-1.5 rounded bg-paper p-1 text-ink-2 hover:bg-panel-2 hover:text-ink" title="Collapse the article text" aria-label="Collapse the article text" onClick={() => app.setReaderOpen(false)}>
                  <PanelLeftClose size={14} />
                </button>
              </div>
              <Reader />
            </main>
            <ResizeHandle value={rightW} onChange={setRightW} min={380} max={() => Math.max(380, Math.min(1000, window.innerWidth - libWidth - 260))} defaultValue={600} invert />
          </>
        ) : <CollapsedStrip label="Article" onExpand={() => app.setReaderOpen(true)} />}
        <section style={showReader ? { width: rightW } : undefined} className={cx("flex min-w-0 flex-col", showReader ? "max-w-[75vw] shrink-0" : "flex-1")}>
          {owner && (
            <div className="border-b border-line bg-lav-soft px-4 py-1.5 text-[12.5px]">
              {me.unitName
                ? <>You see every function of {me.unitName}. Other units are hidden, and the counts on the left are yours.</>
                : me.functions.length
                  ? <>You see what concerns {me.functions.map((f) => `${f.name}, ${f.unitName}`).join(" and ")}. Other units and functions are hidden, and the counts on the left are yours.</>
                  : <>No function in the organisation names {me.name} as its owner, so there is nothing to show.</>}
            </div>
          )}
          <div className="scroll min-h-0 flex-1">
            {tab === "org" && <OrgTab />}
            {tab === "verdict" && <VerdictTab />}
            {tab === "handoff" && <HandoffTab />}
          </div>
        </section>
      </div>
      {modelOpen && <ModelDrawer onClose={() => setModelOpen(false)} />}
    </div>
  );
}

/**
 * Under the top bar: the article before, the one open, and the one after, in the order of the table of contents.
 * The left and up arrow keys go back, right and down forward; space opens or closes the article text. Not while the
 * cursor is in a field.
 */
function ArticleBar({ onSelect, onShow, onToggleReader }: { onSelect: (id: string) => void; onShow: () => void; onToggleReader: () => void }) {
  const app = useApp();
  const toc = useToc(app.regId).data ?? [];
  const status = useStatus(app.regId).data;
  const articles = useMemo(() => toc.filter((t) => t.kind === "article" || t.kind === "annex"), [toc]);
  const i = articles.findIndex((t) => t.id === app.nodeId);
  const cur = i >= 0 ? articles[i] : null;
  // nothing open yet: "next" starts at the first article
  const prev = i > 0 ? articles[i - 1] : null;
  const next = i < 0 ? articles[0] ?? null : articles[i + 1] ?? null;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const back = e.key === "ArrowLeft" || e.key === "ArrowUp";
      const forward = e.key === "ArrowRight" || e.key === "ArrowDown";
      const space = e.key === " ";
      if (!back && !forward && !space) return;
      if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) || t.closest("[role=slider],[role=separator],[role=dialog]"))) return;
      // the keys belong to the bar: no scrolling, and space does not also press the focused button
      e.preventDefault();
      if (space) { if (!e.repeat) onToggleReader(); return; }
      const to = back ? prev : next;
      if (to) onSelect(to.id);
    };
    // a focused button is pressed on the key's release: stop that too, or space would also click it
    const onKeyUp = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === " " && t?.tagName === "BUTTON") e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("keyup", onKeyUp);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("keyup", onKeyUp); };
  });

  const side = (n: typeof prev, dir: "prev" | "next") => {
    const key = <span className="mono hidden shrink-0 rounded border border-line px-1 text-[10px] text-ink-3 md:inline">{dir === "prev" ? "←" : "→"}</span>;
    return (
      <button disabled={!n} onClick={() => n && onSelect(n.id)} title={n ? `${n.label} ${n.title} (${dir === "prev" ? "←" : "→"})` : undefined}
        className={cx("flex min-w-0 flex-1 items-center gap-1.5 px-3 text-[12.5px] text-ink-2 enabled:hover:bg-panel-2 enabled:hover:text-ink disabled:opacity-40", dir === "next" && "justify-end")}>
        {dir === "prev" ? <ChevronLeft size={14} className="shrink-0" /> : key}
        {dir === "next" && <span className="flex-1" />}
        <span className="shrink-0 whitespace-nowrap">{n ? n.label : dir === "prev" ? "Previous" : "Next"}</span>
        {n && <span className="hidden min-w-0 truncate text-ink-3 lg:inline">{n.title}</span>}
        {dir === "prev" && <span className="flex-1" />}
        {dir === "prev" ? key : <ChevronRight size={14} className="shrink-0" />}
      </button>
    );
  };

  return (
    <div className="flex h-8 shrink-0 items-stretch border-b border-line bg-paper">
      {side(prev, "prev")}
      <button onClick={onShow} disabled={!cur} title={cur ? "Show the article text" : undefined}
        className="flex min-w-0 max-w-[50%] shrink items-center justify-center gap-2 border-x border-line px-4 text-[13px] enabled:hover:bg-panel-2">
        {cur ? <>
          <LetterBadge letter={status?.articles[cur.id]?.letter ?? "-"} />
          <span className="shrink-0 whitespace-nowrap">{cur.label}</span>
          <span className="min-w-0 truncate text-ink-2">{cur.title}</span>
          <span className="mono shrink-0 text-[10.5px] text-ink-3">{i + 1}/{articles.length}</span>
        </> : <span className="text-ink-3">No article open</span>}
      </button>
      {side(next, "next")}
    </div>
  );
}

function TabButton({ id, n, label, active }: { id: Tab; n: number; label: string; active: boolean }) {
  const app = useApp();
  return (
    <button onClick={() => app.setTab(id)} className={cx("flex h-full items-center gap-2 border-b-2 px-3 pt-0.5 text-[13.5px]", active ? "border-white text-white" : "border-transparent text-white/60 hover:text-white")}>
      <span className={cx("mono flex h-[18px] w-[18px] items-center justify-center rounded-full text-[10.5px]", active ? "bg-white text-ink" : "bg-white/15 text-white/70")}>{n}</span>
      {label}
    </button>
  );
}

function TopBar({ onModel, tab, owner }: { onModel: () => void; tab: Tab; owner: boolean }) {
  const app = useApp();
  const meta = useMeta().data;
  const regs = useRegulations().data;
  const reg = regs?.find((r) => r.id === app.regId);
  const [menu, setMenu] = useState(false);
  const uid = app.userId;
  const me = meta?.personas.find((p) => p.id === uid);

  return (
    <header className="grid h-12 shrink-0 grid-cols-[1fr_auto_1fr] items-center gap-5 bg-ink px-4 text-white">
      <div className="flex min-w-0 items-baseline gap-2.5">
        <span className="mono text-[13px] tracking-[0.22em]">HLIA</span>
        <span className="hidden text-[12.5px] text-white/60 xl:inline">High-Level Impact Assessment{reg ? ` · ${reg.shortTitle}` : ""}</span>
      </div>
      <nav className="flex h-full items-stretch gap-1 self-stretch">
        {!owner && <TabButton id="org" n={1} label="Organisation" active={tab === "org"} />}
        <TabButton id="verdict" n={owner ? 1 : 2} label="Check" active={tab === "verdict"} />
        <TabButton id="handoff" n={owner ? 2 : 3} label="Hand-off" active={tab === "handoff"} />
      </nav>
      <div className="flex items-center justify-end gap-5">
      <button onClick={onModel} className="mono flex h-7 items-center gap-1.5 rounded-[6px] border border-white/30 px-2 text-[10.5px] uppercase tracking-wide text-white/85 hover:border-pink hover:text-pink" title="Model provider, prompts and recent calls">
        <Cpu size={12} /> {meta ? (meta.provider === "mock" ? "Mock model" : `${meta.provider} · ${meta.model}`) : "…"}
      </button>
      <div className="relative">
        <button onClick={() => setMenu((m) => !m)} className="flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[13px] hover:bg-white/10">
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-lav text-[11px] text-ink">{me?.name[0] ?? "?"}</span>
          {me?.name ?? "…"} <ChevronDown size={13} />
        </button>
        {menu && (
          <div className="absolute right-0 top-9 z-40 w-64 rounded-[6px] border border-ink bg-paper p-1 text-ink">
            <div className="eyebrow px-2 py-1.5">Acting as</div>
            {meta?.personas.map((p) => (
              <button key={p.id} onClick={() => { app.setUserId(p.id); setMenu(false); }} className={cx("flex w-full flex-col items-start rounded px-2 py-1.5 text-left hover:bg-panel-2", p.id === uid && "bg-panel")}>
                <span className="text-[13px]">{p.name}</span>
                <span className="text-[11.5px] text-ink-2">{p.title}</span>
              </button>
            ))}
          </div>
        )}
      </div>
      </div>
    </header>
  );
}
