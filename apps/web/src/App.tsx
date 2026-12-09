import { useEffect, useState } from "react";
import { ChevronDown, Cpu } from "lucide-react";
import { useApp, useMe, useMeta, useRegulations, useStatus, type Tab } from "./hooks";
import { cx } from "./components/ui";
import { Library } from "./components/Library";
import { Reader } from "./components/Reader";
import { OrgTab } from "./components/OrgTab";
import { CheckTab } from "./components/CheckTab";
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

export function App() {
  const app = useApp();
  const [modelOpen, setModelOpen] = useState(false);
  const [libW, setLibW] = useStoredNumber("hlia.libraryWidth", 300);
  const [rightW, setRightW] = useStoredNumber("hlia.rightWidth", 600);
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
  }, [runState, app.regId, qc]);

  return (
    <div className="flex h-full flex-col">
      <TopBar onModel={() => setModelOpen(true)} tab={tab} owner={owner} />
      <div className="flex min-h-0 flex-1">
        <aside style={{ width: libW }} className="flex max-w-[40vw] shrink-0 flex-col border-r border-line bg-panel">
          <Library
            readerOpen={app.readerOpen}
            onToggleReader={() => app.setReaderOpen(!app.readerOpen)}
            onSelectArticle={(id) => {
              app.setNodeId(id);
              // The Details tab keeps its article text closed until "Show article" is pressed: a click there
              // selects the article's check, it does not push the reader open. Other tabs still open it.
              if (tab !== "check") app.setReaderOpen(true);
            }}
          />
        </aside>
        <ResizeHandle value={libW} onChange={setLibW} min={200} max={() => Math.max(200, Math.min(520, window.innerWidth - (showReader ? rightW + 260 : 340)))} defaultValue={300} />
        {showReader && (
          <>
            <main className="scroll min-w-[260px] flex-1 border-r border-line"><Reader /></main>
            <ResizeHandle value={rightW} onChange={setRightW} min={380} max={() => Math.max(380, Math.min(1000, window.innerWidth - libW - 260))} defaultValue={600} invert />
          </>
        )}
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
            {tab === "check" && <CheckTab />}
            {tab === "handoff" && <HandoffTab />}
          </div>
        </section>
      </div>
      {modelOpen && <ModelDrawer onClose={() => setModelOpen(false)} />}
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
        <TabButton id="verdict" n={owner ? 1 : 2} label="Overview" active={tab === "verdict"} />
        <TabButton id="check" n={owner ? 2 : 3} label="Details" active={tab === "check"} />
        <TabButton id="handoff" n={owner ? 3 : 4} label="Hand-off" active={tab === "handoff"} />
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
