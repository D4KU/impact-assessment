import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, ChevronRight, CircleHelp, Cpu, Minus, Pencil, Play, Plus, RefreshCw, ShieldCheck, X } from "lucide-react";
import { nodePath, post, type Letter, type VerdictFields, type VerdictProposal, type VerdictTexts, type VerdictVersion } from "../api";
import { useAct, useApp, useMe, useScope, useStatus, useVerdictTexts } from "../hooks";
import { ArticleView, RegulationPanel, RunStatus } from "./CheckTab";
import { Button, Chip, cx, Empty, ErrorNote, Segmented, Spinner } from "./ui";

/**
 * Tab 2, Check. At the head the regulation as a whole (how the company falls under it, open questions, the run).
 * Below it the final verdict of one article next to its text, in the export's columns (rationale, functional areas,
 * processes impacted), as a stack of versions, newest on top. Only the newest can be edited, and only by someone who
 * may sign the article off; older versions are read-only for everyone. Each version marks what changed against the one
 * below it; model versions are set apart and show the model's confidence.
 *
 * Who wrote the newest version decides what a re-check does. The model: its new version goes on top. A person: runs
 * over the whole regulation skip the article, it is re-checked here on its own, and the model's version waits on top
 * as a proposal to confirm or dismiss; confirming is only ever needed there.
 *
 * The Details view shows the layered check behind the verdict. It is offered while the model wrote the latest version
 * or proposes one: after a person's edit the verdict no longer rests on the tree alone.
 */
export function VerdictTab() {
  return (
    <div className="p-4">
      <RegulationPanel />
      <ArticleOverview />
    </div>
  );
}

function ArticleOverview() {
  const app = useApp();
  const me = useMe().data;
  const q = useVerdictTexts(app.nodeId);
  const run = useStatus(app.regId).data?.run;
  const running = run?.status === "running";
  const [writing, setWriting] = useState(false);
  const [view, setView] = useState<"verdict" | "details">("verdict");
  const recheck = useAct(() => post<VerdictTexts>(`${nodePath(app.nodeId!)}/verdict-text/recheck`));
  // a re-check whose result matches what the model last wrote adds nothing: say so, or the button seems dead
  const [sameNote, setSameNote] = useState<{ nodeId: string; text: string } | null>(null);
  const runRecheck = () => {
    const before = q.data;
    setSameNote(null);
    recheck.mutate(undefined, {
      onSuccess: (after) => {
        if (!before || !after) return;
        const unchanged = after.versions[0]?.version === before.versions[0]?.version && (after.proposal?.at ?? null) === (before.proposal?.at ?? null);
        if (!unchanged) return;
        const lastModel = before.proposal ? "the waiting proposal" : (() => { const m = before.versions.find((x) => x.model) ?? before.versions[0]; return m ? `v${m.version}` : "its last version"; })();
        setSameNote({ nodeId: after.regNodeId, text: `The model's check gives the same result as ${lastModel}. Nothing new to propose.` });
      },
    });
  };
  const check = useAct(() => post(`${nodePath(app.nodeId!)}/check`));
  const scope = useScope(app.regId).data;
  const hasScope = !!scope && !scope.none;

  if (!app.nodeId) return <Empty title="Select an article">Pick an article or annex in the table of contents to see its final verdict here.</Empty>;
  if (!q.data) return <div className="py-4"><Spinner /></div>;
  const v = q.data;
  const details = view === "details" && v.detailsAvailable;
  return (
    <div className="border-t border-line pt-3">
      <div className="flex flex-wrap items-center gap-2.5 pb-3">
        {(v.checked || v.versions.length > 0) && <VerdictMark letter={v.letter} size="lg" />}
        <div className="min-w-[160px] flex-1">
          <div className="flex items-center gap-2 text-[16px] leading-tight">
            {v.label}
            {(v.checked || v.versions.length > 0) && (v.verified
              ? <Chip tone="ink" title={`Verified by ${v.verified.by}, ${new Date(v.verified.at).toLocaleString()}`}><ShieldCheck size={11} className="mr-1" /> Verified</Chip>
              : <Chip tone="mute" title="Nobody has verified this article yet">Not verified</Chip>)}
          </div>
          <div className="truncate text-[13px] text-ink-2">{v.title}</div>
        </div>
        {v.detailsAvailable && (
          <Segmented value={details ? "details" : "verdict"} onChange={setView}
            options={[{ value: "verdict", label: "Verdict" }, { value: "details", label: "Details" }]} />
        )}
        {/* the model wrote the latest version: the owner of the assessment can run it again for this article alone */}
        {v.checked && !v.editedBy && me?.lead && (
          <Button size="sm" variant="ghost" busy={recheck.isPending} disabled={running} onClick={runRecheck}
            title={running ? "Wait until the current run has finished" : "Runs the model again for this article only"}>
            <RefreshCw size={12} /> Re-check
          </Button>
        )}
        {/* the actions for the whole regulation (run status, the "..." menu), moved here from their own row */}
        {me?.lead && hasScope && <span className="flex items-center gap-2"><RunStatus align="left" /></span>}
      </div>
      <ErrorNote error={check.error ?? recheck.error} />
      {sameNote?.nodeId === app.nodeId && (
        <div className="mb-2 flex items-center gap-2 rounded-[6px] border border-line px-2.5 py-1.5 text-[12px] text-ink-2">
          <RefreshCw size={12} className="shrink-0" />
          <span className="min-w-0 flex-1">{sameNote.text}</span>
          <button className="text-ink-3 hover:text-ink" title="Close" onClick={() => setSameNote(null)}><X size={12} /></button>
        </div>
      )}
      {details ? <ArticleView /> : (
        <>
          {v.editedBy && v.versions.length > 0 && (
            <div className="mb-2 flex items-center gap-2 rounded-[6px] bg-panel px-2.5 py-1.5 text-[12px] text-ink-2">
              <span className="min-w-0 flex-1">
                {v.editedBy} wrote the latest version, so checks over the whole regulation skip this article{v.proposal ? "" : " and the Details view is closed"}.
                {v.canEdit ? " Re-check it here: the model's new version arrives as a proposal to confirm or dismiss." : " Someone with edit rights can re-check it here."}
              </span>
              {v.canEdit && <Button size="sm" busy={recheck.isPending} disabled={running} onClick={runRecheck} title={running ? "Wait until the current run has finished" : "Runs the model for this article only"}><RefreshCw size={12} /> Re-check with the model</Button>}
            </div>
          )}
          {!v.checked || (!v.versions.length && !v.proposal) ? (
            <Empty title={running ? "The check is running" : "Not checked yet"}>
              {running ? "The model's version for this article appears here once the run has passed it." : "Once this article has been checked, the model's version of its verdict appears here."}
              {!running && !v.checked && me?.lead && <div className="mt-3"><Button busy={check.isPending} onClick={() => check.mutate()}><Play size={13} /> Check this article</Button></div>}
              {!running && !v.checked && v.canEdit && (writing
                ? <div className="mt-3 text-left"><VersionForm data={v} base={0} onClose={() => setWriting(false)} /></div>
                : <div className="mt-2"><Button variant="ghost" onClick={() => setWriting(true)}><Pencil size={13} /> Write the verdict yourself</Button><div className="mt-1 text-[11.5px] text-ink-3">Checks over the whole regulation then skip this article.</div></div>)}
            </Empty>
          ) : <VersionStack data={v} />}
        </>
      )}
    </div>
  );
}

const MARK: Record<Letter, { title: string; cls: string; icon: ReactNode }> = {
  A: { title: "Applies", cls: "border-ink bg-ink text-white", icon: <Check strokeWidth={2.5} /> },
  NA: { title: "Does not apply", cls: "border-ink-3 bg-paper text-ink-2", icon: <X strokeWidth={2.5} /> },
  "?": { title: "Needs information", cls: "border-lav bg-lav text-ink", icon: <CircleHelp /> },
  "-": { title: "Not checked", cls: "border-line bg-paper text-ink-3", icon: <Minus /> },
};
/** The verdict as a sign: a check for "applies", a cross for "does not apply". */
function VerdictMark({ letter, size = "sm" }: { letter: Letter; size?: "sm" | "lg" }) {
  const m = MARK[letter] ?? MARK["-"];
  const px = size === "lg" ? 28 : 18;
  return (
    <span title={m.title} aria-label={m.title} role="img" style={{ width: px, height: px }}
      className={cx("inline-flex shrink-0 items-center justify-center rounded-full border [&>svg]:h-[62%] [&>svg]:w-[62%]", m.cls)}>
      {m.icon}
    </span>
  );
}

function VersionStack({ data }: { data: VerdictTexts }) {
  const latestNo = data.versions[0]?.version ?? 0;
  const [open, setOpen] = useState<Set<number>>(() => new Set([latestNo]));
  // a new version on top (an edit, a confirmed proposal, another article) opens that one and folds the rest
  useEffect(() => { setOpen(new Set([latestNo])); }, [data.regNodeId, latestNo]);
  const toggle = (n: number) => setOpen((s) => { const t = new Set(s); if (t.has(n)) t.delete(n); else t.add(n); return t; });
  return (
    <div className="space-y-2">
      {data.proposal && <ProposalCard data={data} p={data.proposal} />}
      {data.versions.map((v, i) => (
        <VersionCard key={`${data.regNodeId}:${v.version}`} data={data} v={v} prev={data.versions[i + 1]} latest={i === 0}
          canEdit={i === 0 && data.canEdit} open={open.has(v.version)} onToggle={() => toggle(v.version)} />
      ))}
      <div className="pt-1 text-[11.5px] text-ink-3">
        Newest on top; the export writes the newest. <span className="rounded-[3px] border border-lav bg-panel px-1 text-ink-2"><Cpu size={10} className="inline" /> Model</span> marks a version the model wrote.
        {" "}<mark className="rounded-[3px] bg-lav-soft px-0.5 text-ink">Highlighted</mark> is new against the version below, <del>struck through</del> was taken out.
        {" "}{data.canEdit ? "Only the newest version can be edited; saving adds a new version." : "Versions are read-only. The owner of the assessment and the owners of functions this article concerns can edit the newest one."}
      </div>
    </div>
  );
}

const when = (at: string) => new Date(at).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

/** Changes between two versions: changed spans of the rationale plus entries added to or taken from the lists. */
function countChanges(a: VerdictFields & { letter: Letter }, b: VerdictFields & { letter: Letter }) {
  const text = diffWords(a.rationale, b.rationale).filter((p) => p.kind !== "same" && p.text.trim()).length;
  const list = (x: string[], y: string[]) => x.filter((e) => !y.includes(e)).length + y.filter((e) => !x.includes(e)).length;
  return (a.letter !== b.letter ? 1 : 0) + text + list(a.functions, b.functions) + list(a.processes, b.processes);
}
const changesLabel = (n: number) => (n ? `${n} change${n === 1 ? "" : "s"}` : "no change");

/** Rationale, functional areas and processes of one version, with what changed against `before` marked. */
function Fields({ f, before }: { f: VerdictFields; before?: VerdictFields }) {
  return (
    <div className="space-y-2.5">
      <Section label="Rationale">
        {f.rationale || before?.rationale ? <DiffText before={before?.rationale} after={f.rationale} /> : <span className="text-[12.5px] text-ink-3">None given.</span>}
      </Section>
      <Section label="Functional areas"><DiffList before={before?.functions} after={f.functions} /></Section>
      <Section label="Processes impacted"><DiffList before={before?.processes} after={f.processes} /></Section>
    </div>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  return <div><div className="eyebrow pb-1">{label}</div>{children}</div>;
}

function DiffText({ before, after }: { before?: string; after: string }) {
  const parts = useMemo(() => (before !== undefined ? diffWords(before, after) : [{ kind: "same" as const, text: after }]), [before, after]);
  return (
    <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed">
      {parts.map((p, i) => p.kind === "same" ? <span key={i}>{p.text}</span>
        : p.kind === "add" ? <mark key={i} className="rounded-[3px] bg-lav-soft text-ink shadow-[inset_0_-1px_0_var(--color-lav)]">{p.text}</mark>
          : <del key={i} className="text-ink-3">{p.text}</del>)}
    </div>
  );
}

/** List entries as chips: new ones highlighted, removed ones struck through after the rest. */
function DiffList({ before, after }: { before?: string[]; after: string[] }) {
  const removed = before ? before.filter((x) => !after.includes(x)) : [];
  if (!after.length && !removed.length) return <span className="text-[12.5px] text-ink-3">None named.</span>;
  return (
    <div className="flex flex-wrap gap-1">
      {after.map((x) => {
        const added = !!before && !before.includes(x);
        return <span key={x} className={cx("rounded-[4px] border px-1.5 py-px text-[12.5px]", added ? "border-lav bg-lav-soft text-ink" : "border-line bg-paper")}>{x}</span>;
      })}
      {removed.map((x) => <del key={`-${x}`} className="rounded-[4px] border border-dashed border-line px-1.5 py-px text-[12.5px] text-ink-3">{x}</del>)}
    </div>
  );
}

/** Who wrote a version: the model with its confidence, or a person's name. */
function Author({ model, by, confidence }: { model: boolean; by: string; confidence: string | null }) {
  if (!model) return <span className="text-[13px]">{by}</span>;
  return (
    <span className="flex shrink-0 items-center gap-1 rounded-[4px] border border-lav bg-paper px-1.5 text-[12px]" title="Written by the model">
      <Cpu size={11} /> Model{confidence && <span className="text-ink-2">· confidence {confidence}</span>}
    </span>
  );
}

/** The company facts a model version rests on, listed by id; each leads to the facts in the Organisation tab. */
function FactsLine({ regId }: { regId: string }) {
  const app = useApp();
  const facts = useScope(regId).data?.facts ?? [];
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1 text-[12px] text-ink-2">
      <span>Rests on {facts.length} fact{facts.length === 1 ? "" : "s"}:</span>
      {facts.map((f) => (
        <button key={f.id} onClick={app.showRegulationFacts} title={f.statement} className="mono rounded-[4px] border border-line bg-paper px-1 text-[10.5px] hover:border-ink">{f.id}</button>
      ))}
    </div>
  );
}

/** The model's version that waits for a person's decision: waits on top of the stack until someone with edit rights decides. */
function ProposalCard({ data, p }: { data: VerdictTexts; p: VerdictProposal }) {
  const latest = data.versions[0];
  const app = useApp();
  const decide = useAct((confirm: boolean) => post(`${nodePath(data.regNodeId)}/verdict-text/proposal`, { confirm }));
  return (
    <div className="rounded-[10px] border border-dashed border-lav bg-panel">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 px-3 py-2">
        <VerdictMark letter={p.letter} />
        <Author model by="model" confidence={p.confidence} />
        <span className="text-[12px] text-ink-3">· {when(p.at)} · {latest ? `${changesLabel(countChanges(latest, p))} against v${latest.version}` : "first version"}</span>
        <span className="flex-1" />
        <Chip tone="lav" title="Not part of the history, nor of the export, until someone accepts it">Proposal</Chip>
      </div>
      <div className="border-t border-lav/60 px-3 py-2.5">
        <FactsLine regId={app.regId} />
        <Fields f={p} before={latest} />
        {data.canEdit ? (
          <div className="mt-3 flex items-center gap-1.5">
            <Button size="sm" variant="primary" busy={decide.isPending} onClick={() => decide.mutate(true)}><Check size={12} /> Accept as version {(latest?.version ?? 0) + 1}</Button>
            <Button size="sm" variant="ghost" disabled={decide.isPending} onClick={() => decide.mutate(false)}><X size={12} /> Dismiss</Button>
          </div>
        ) : <div className="mt-2 text-[11.5px] text-ink-3">Someone with edit rights accepts or dismisses it.</div>}
        <div className="mt-1.5"><ErrorNote error={decide.error} /></div>
      </div>
    </div>
  );
}

type Draft = VerdictFields & { letter: Letter };

/**
 * Edit form for a new version on top of `base` (0: none yet). The first version of an article, written before the
 * model checked it, needs every input; a later one needs a change, and a changed verdict needs a changed rationale.
 */
function VersionForm({ data, base, initial, onClose }: { data: VerdictTexts; base: number; initial?: Draft; onClose: () => void }) {
  const [draft, setDraft] = useState<Draft>(initial ? { letter: initial.letter, rationale: initial.rationale, functions: [...initial.functions], processes: [...initial.processes] } : { letter: "-", rationale: "", functions: [], processes: [] });
  const save = useAct((f: Draft) => post(`${nodePath(data.regNodeId)}/verdict-text`, { base, ...f }));
  const rationale = draft.rationale.trim();
  let hint = initial ? `Version ${base} stays as it is.` : "";
  let ok = true;
  if (initial) {
    if (countChanges(initial, { ...draft, rationale }) === 0) ok = false;
    else if (draft.letter !== initial.letter && rationale === initial.rationale) { ok = false; hint = "A changed verdict needs a changed rationale that says why."; }
  } else if (draft.letter === "-" || !rationale || !draft.functions.length || !draft.processes.length) {
    ok = false; hint = "A first version needs a verdict, a rationale, functional areas and processes. The model has not checked this article yet.";
  }
  return (
    <form onSubmit={(e) => { e.preventDefault(); if (ok) save.mutate(draft, { onSuccess: onClose }); }} className="space-y-2.5">
      <Section label="Verdict">
        <Segmented value={draft.letter} onChange={(letter) => setDraft({ ...draft, letter: letter as Letter })}
          options={[{ value: "A", label: "Applies" }, { value: "NA", label: "Does not apply" }]} />
      </Section>
      <Section label="Rationale">
        <textarea autoFocus value={draft.rationale} onChange={(e) => setDraft({ ...draft, rationale: e.target.value })} rows={Math.min(18, Math.max(4, draft.rationale.split("\n").length + 2))}
          className="w-full resize-y rounded-[6px] border border-line bg-paper p-2 text-[13.5px] leading-relaxed outline-none focus:border-ink" />
      </Section>
      <Section label="Functional areas">
        <MultiPick values={draft.functions} options={data.options.functions} onChange={(functions) => setDraft({ ...draft, functions })} placeholder="Pick a function or type your own" />
      </Section>
      <Section label="Processes impacted">
        <MultiPick values={draft.processes} options={data.options.processes} onChange={(processes) => setDraft({ ...draft, processes })} placeholder="Pick a process or type your own" />
      </Section>
      <div className="flex items-center gap-1.5">
        <Button variant="primary" size="sm" busy={save.isPending} disabled={!ok}>Save as version {base + 1}</Button>
        <Button variant="ghost" size="sm" type="button" onClick={onClose}>Cancel</Button>
        <span className="text-[11.5px] text-ink-3">{hint}</span>
      </div>
      <ErrorNote error={save.error} />
    </form>
  );
}

function VersionCard({ data, v, prev, latest, canEdit, open, onToggle }: {
  data: VerdictTexts; v: VerdictVersion; prev?: VerdictVersion; latest: boolean; canEdit: boolean; open: boolean; onToggle: () => void;
}) {
  const [edit, setEditing] = useState(false);
  // a version that is no longer the newest (a re-check or another person's edit put one on top) is read-only:
  // the form it may have had open is dropped
  const editing = edit && canEdit;
  useEffect(() => { if (!canEdit) setEditing(false); }, [canEdit]);
  const app = useApp();
  const changes = useMemo(() => (prev ? countChanges(prev, v) : 0), [prev, v]);
  const startEdit = () => { setEditing(true); if (!open) onToggle(); };
  // the model's only version can be taken over as it stands: it becomes the person's, and the article is verified
  const canVerify = canEdit && v.model && data.versions.length === 1 && !data.proposal;
  const verify = useAct(() => post(`${nodePath(data.regNodeId)}/verdict-text/verify`));

  return (
    <div className={cx("rounded-[10px] border", latest ? "border-ink" : v.model ? "border-lav" : "border-line", v.model && "bg-panel")}>
      <div className="flex flex-wrap items-center gap-2 px-3 py-2">
        <button onClick={onToggle} aria-expanded={open} className="flex min-w-[240px] flex-1 flex-wrap items-center gap-x-2 gap-y-0.5 text-left">
          {open ? <ChevronDown size={14} className="shrink-0 text-ink-2" /> : <ChevronRight size={14} className="shrink-0 text-ink-2" />}
          <span className="mono shrink-0 text-[11px] text-ink-2">v{v.version}</span>
          <VerdictMark letter={v.letter} />
          <Author model={v.model} by={v.by} confidence={v.confidence} />
          <span className="text-[12px] text-ink-3">· {when(v.at)}{v.confirmedBy && v.confirmedAt ? ` · confirmed by ${v.confirmedBy} ${when(v.confirmedAt)}` : ""}</span>
          {prev && <span className="shrink-0 text-[11.5px] text-ink-3">· {changesLabel(changes)}</span>}
        </button>
        <span className="flex shrink-0 items-center gap-1.5 whitespace-nowrap">
        {latest ? <Chip tone="ink">Latest</Chip> : <Chip tone="mute" title="Older versions cannot be edited">Read-only</Chip>}
        {canVerify && !editing && <Button size="sm" variant="ghost" busy={verify.isPending} onClick={() => verify.mutate()} title="Take over this version as it stands: it becomes yours and the article counts as verified"><ShieldCheck size={12} /> Verify</Button>}
        {canEdit && !editing && <Button size="sm" variant="ghost" onClick={startEdit}><Pencil size={12} /> Edit</Button>}
        </span>
      </div>
      {verify.error && <div className="px-3 pb-2"><ErrorNote error={verify.error} /></div>}
      {open && (
        <div className={cx("border-t px-3 py-2.5", v.model ? "border-lav/60" : "border-line")}>
          {editing ? (
            <VersionForm data={data} base={v.version} initial={v} onClose={() => setEditing(false)} />
          ) : <>{v.model && <FactsLine regId={app.regId} />}<Fields f={v} before={prev} /></>}
        </div>
      )}
    </div>
  );
}

/**
 * A list picked from known entries, or typed: chips for what is chosen, an input that filters the entries below it.
 * Enter takes the highlighted entry, or the typed text as a value of its own.
 */
function MultiPick({ values, options, onChange, placeholder }: { values: string[]; options: string[]; onChange: (v: string[]) => void; placeholder: string }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const t = q.trim();
  const matches = options.filter((o) => !values.includes(o) && o.toLowerCase().includes(t.toLowerCase())).slice(0, 50);
  const custom = t && !options.some((o) => o.toLowerCase() === t.toLowerCase()) && !values.includes(t) ? t : null;
  const items = [...matches.map((o) => ({ value: o, custom: false })), ...(custom ? [{ value: custom, custom: true }] : [])];
  const add = (x: string) => { onChange([...values, x]); setQ(""); setHi(0); input.current?.focus(); };
  const remove = (x: string) => onChange(values.filter((y) => y !== x));

  return (
    <div className="relative">
      <div className="flex min-h-8 flex-wrap items-center gap-1 rounded-[6px] border border-line bg-paper px-1.5 py-1 focus-within:border-ink" onClick={() => input.current?.focus()}>
        {values.map((x) => (
          <span key={x} className="inline-flex items-center gap-1 rounded-[4px] border border-line bg-panel px-1.5 py-px text-[12.5px]">
            {x}<button type="button" onClick={(e) => { e.stopPropagation(); remove(x); }} className="text-ink-3 hover:text-ink" aria-label={`Remove ${x}`}><X size={11} /></button>
          </span>
        ))}
        <input ref={input} value={q} placeholder={values.length ? "" : placeholder}
          onChange={(e) => { setQ(e.target.value); setOpen(true); setHi(0); }}
          onFocus={() => setOpen(true)} onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setOpen(true); setHi((h) => Math.min(h + 1, items.length - 1)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setHi((h) => Math.max(h - 1, 0)); }
            else if (e.key === "Enter") { e.preventDefault(); const it = items[hi]; if (it) add(it.value); }
            else if (e.key === "Escape") setOpen(false);
            else if (e.key === "Backspace" && !q && values.length) remove(values[values.length - 1]);
          }}
          className="h-6 min-w-[140px] flex-1 bg-transparent px-1 text-[13px] outline-none" />
      </div>
      {open && items.length > 0 && (
        <div className="scroll absolute left-0 right-0 top-full z-30 mt-1 max-h-60 rounded-[6px] border border-ink bg-paper p-1">
          {items.map((it, i) => (
            <button key={(it.custom ? "+" : "") + it.value} type="button" onMouseDown={(e) => { e.preventDefault(); add(it.value); }} onMouseEnter={() => setHi(i)}
              className={cx("flex w-full items-center gap-1.5 rounded px-2 py-1 text-left text-[12.5px]", i === hi && "bg-panel-2")}>
              {it.custom ? <><Plus size={12} className="shrink-0" /> Add “{it.value}”</> : it.value}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

type Part = { kind: "same" | "add" | "del"; text: string };

/**
 * Word-level difference between two texts (longest common subsequence over words, punctuation marks and the spaces
 * between them). Punctuation is a token of its own, so adding a comma after a word marks the comma, not the word.
 */
export function diffWords(a: string, b: string): Part[] {
  const words = (t: string) => t.match(/\s+|[\p{L}\p{N}&@_-]+|[^\s\p{L}\p{N}]/gu) ?? [];
  const x = words(a), y = words(b);
  const n = x.length, m = y.length;
  // texts are a few hundred words; beyond that a word diff is no longer readable anyway
  if (n * m > 4_000_000) return [{ kind: "del", text: a }, { kind: "add", text: b }];
  const L = new Uint32Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i--)
    for (let j = m - 1; j >= 0; j--)
      L[i * (m + 1) + j] = x[i] === y[j] ? L[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(L[(i + 1) * (m + 1) + j], L[i * (m + 1) + j + 1]);
  const out: Part[] = [];
  const push = (kind: Part["kind"], text: string) => {
    const last = out[out.length - 1];
    if (last?.kind === kind) last.text += text; else out.push({ kind, text });
  };
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (x[i] === y[j]) { push("same", x[i]); i++; j++; }
    else if (L[(i + 1) * (m + 1) + j] >= L[i * (m + 1) + j + 1]) push("del", x[i++]);
    else push("add", y[j++]);
  }
  while (i < n) push("del", x[i++]);
  while (j < m) push("add", y[j++]);
  return out;
}
