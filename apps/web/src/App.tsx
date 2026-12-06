import { useEffect, useState } from "react";
import { ChevronDown, Cpu, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useApp, useMe, useMeta, useQuestions, useRegulations, useStatus, type Tab } from "./hooks";
import { cx } from "./components/ui";
import { Library } from "./components/Library";
import { Reader } from "./components/Reader";
import { OrgTab } from "./components/OrgTab";
import { CheckTab } from "./components/CheckTab";
import { QuestionsTab } from "./components/QuestionsTab";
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
  const [readerOpen, setReaderOpen] = useState(true);
  const [libW, setLibW] = useStoredNumber("hlia.libraryWidth", 300);
  const [rightW, setRightW] = useStoredNumber("hlia.rightWidth", 600);
  const me = useMe().data;
  const owner = !!me && !me.lead;
  // a function owner has no Organisation tab
  const tab: Tab = owner && app.tab === "org" ? "check" : app.tab;
  // the article text stays in place on every tab, so the layout does not jump when switching tabs
  const showReader = readerOpen;
  const scoped = !!useRegulations().data?.find((r) => r.id === app.regId)?.scoped;
  const openQuestions = (useQuestions(app.regId, scoped).data ?? []).filter((q) => !q.answer).length;
  // a run raises questions while nobody clicks anything: fetch them again when it starts, pauses or ends
  const qc = useQueryClient();
  const runState = useStatus(app.regId).data?.run?.status;
  useEffect(() => { void qc.invalidateQueries({ queryKey: ["questions", app.regId] }); }, [runState, app.regId, qc]);

  return (
    <div className="flex h-full flex-col">
      <TopBar onModel={() => setModelOpen(true)} />
      <div className="flex min-h-0 flex-1">
        <aside style={{ width: libW }} className="flex max-w-[40vw] shrink-0 flex-col border-r border-line bg-panel"><Library /></aside>
        <ResizeHandle value={libW} onChange={setLibW} min={200} max={() => Math.max(200, Math.min(520, window.innerWidth - (showReader ? rightW + 260 : 340)))} defaultValue={300} />
        {showReader && (
          <>
            <main className="scroll min-w-[260px] flex-1 border-r border-line"><Reader /></main>
            <ResizeHandle value={rightW} onChange={setRightW} min={380} max={() => Math.max(380, Math.min(1000, window.innerWidth - libW - 260))} defaultValue={600} invert />
          </>
        )}
        <section style={showReader ? { width: rightW } : undefined} className={cx("flex min-w-0 flex-col", showReader ? "max-w-[75vw] shrink-0" : "flex-1")}>
          <div className="flex items-center gap-1 border-b border-line px-3 pt-2">
            <button className="mb-1.5 mr-1 rounded p-1 text-ink-2 hover:bg-panel-2" title={readerOpen ? "Hide the article text" : "Show the article text"} onClick={() => setReaderOpen((o) => !o)}>
              {readerOpen ? <PanelLeftClose size={16} /> : <PanelLeftOpen size={16} />}
            </button>
            {!owner && <TabButton id="org" n={1} label="Organisation" active={tab === "org"} />}
            <TabButton id="check" n={owner ? 1 : 2} label="Check" active={tab === "check"} />
            <TabButton id="questions" n={owner ? 2 : 3} label="Questions" count={openQuestions} active={tab === "questions"} />
            <TabButton id="handoff" n={owner ? 3 : 4} label="Hand-off" active={tab === "handoff"} />
          </div>
          {owner && (
            <div className="border-b border-line bg-lav-soft px-4 py-1.5 text-[12.5px]">
              {me.functions.length
                ? <>You see what concerns {me.functions.map((f) => `${f.name}, ${f.unitName}`).join(" and ")}. Other units and functions are hidden, and the counts on the left are yours.</>
                : <>No function in the organisation names {me.name} as its owner, so there is nothing to show.</>}
            </div>
          )}
          <div className="scroll min-h-0 flex-1">
            {tab === "org" && <OrgTab />}
            {tab === "check" && <CheckTab />}
            {tab === "questions" && <QuestionsTab />}
            {tab === "handoff" && <HandoffTab />}
          </div>
        </section>
      </div>
      {modelOpen && <ModelDrawer onClose={() => setModelOpen(false)} />}
    </div>
  );
}

function TabButton({ id, n, label, count = 0, active }: { id: Tab; n: number; label: string; count?: number; active: boolean }) {
  const app = useApp();
  return (
    <button onClick={() => app.setTab(id)} className={cx("-mb-px flex items-center gap-2 border-b-2 px-3 pb-2 pt-1.5 text-[13.5px]", active ? "border-ink text-ink" : "border-transparent text-ink-2 hover:text-ink")}>
      <span className={cx("mono flex h-[18px] w-[18px] items-center justify-center rounded-full text-[10.5px]", active ? "bg-ink text-white" : "bg-panel-2 text-ink-2")}>{n}</span>
      {label}
      {count > 0 && <span className="mono rounded-full bg-lav px-1.5 text-[10px] text-ink" title={`${count} open`}>{count}</span>}
    </button>
  );
}

function TopBar({ onModel }: { onModel: () => void }) {
  const app = useApp();
  const meta = useMeta().data;
  const regs = useRegulations().data;
  const reg = regs?.find((r) => r.id === app.regId);
  const [menu, setMenu] = useState(false);
  const uid = app.userId;
  const me = meta?.personas.find((p) => p.id === uid);

  return (
    <header className="flex h-12 shrink-0 items-center gap-5 bg-ink px-4 text-white">
      <div className="flex items-baseline gap-2.5">
        <span className="mono text-[13px] tracking-[0.22em]">HLIA</span>
        <span className="text-[12.5px] text-white/60">High-Level Impact Assessment{reg ? ` · ${reg.shortTitle}` : ""}</span>
      </div>
      <div className="flex-1" />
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
    </header>
  );
}
