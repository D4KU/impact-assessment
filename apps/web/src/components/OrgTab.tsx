import { useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, FileText, Plus, Search, Trash2, Upload, X } from "lucide-react";
import { del, get, post, type Fact, type Org, type OrgUnit, type Source } from "../api";
import { useAct, useOrg } from "../hooks";
import { Button, Chip, cx, Empty, ErrorNote, SectionTitle, Spinner } from "./ui";
import { useQuery } from "@tanstack/react-query";
import { RegulationFactGroups } from "./RegulationFacts";

/** Tab 1: the company context. The model drafts from documents, a person accepts and scopes. Nothing is locked: a check reads it as it stands. */
export function OrgTab() {
  const org = useOrg();
  if (!org.data) return <div className="p-6"><Spinner /></div>;
  if (!org.data.units.length) return <CompanySearch />;
  return <Loaded org={org.data} />;
}

function CompanySearch() {
  const [q, setQ] = useState("Philips");
  const search = useAct(() => post("/org/search", { query: q }));
  return (
    <div className="mx-auto max-w-xl px-6 py-16">
      <div className="eyebrow">Step 1 · Organisation</div>
      <h2 className="mt-2 text-[24px] leading-tight">Which company is being assessed?</h2>
      <p className="mt-2 text-[13.5px] text-ink-2">
        The app starts from what the company publishes about itself: group, segments, businesses and business units. Internal documents then add functions, owners, processes and SOPs.
      </p>
      <form className="mt-5 flex gap-2" onSubmit={(e) => { e.preventDefault(); search.mutate(); }}>
        <div className="flex h-9 flex-1 items-center gap-2 rounded-[6px] border border-line px-2.5 focus-within:border-ink">
          <Search size={15} className="text-ink-2" />
          <input value={q} onChange={(e) => setQ(e.target.value)} className="h-full flex-1 bg-transparent outline-none" placeholder="Company name" />
        </div>
        <Button variant="primary" busy={search.isPending} className="h-9">Load public structure</Button>
      </form>
      <div className="mt-3"><ErrorNote error={search.error} /></div>
      <p className="mt-4 text-[12px] text-ink-3">Prototype: the public structure comes from a prepared research snapshot with sources, not from a live web search.</p>
    </div>
  );
}

const srcText = (s: Source) =>
  s?.type === "public" ? `Public source${s.asOf ? `, as of ${s.asOf}` : ""}: ${s.ref ?? ""}` : s?.type === "document" ? `From ${s.ref}${s.quote ? `: “${s.quote}”` : ""}` : s?.type === "answer" ? `Answer by ${s.by} to: ${s.question}` : s?.type === "manual" ? `Entered by ${s.ref}` : "";

function Review({ kind, id }: { kind: string; id: string }) {
  const act = useAct((action: "accept" | "reject") => post(`/org/proposals/${kind}/${encodeURIComponent(id)}`, { action }));
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1">
      <Chip tone="lav">proposed</Chip>
      <button title="Accept" className="rounded border border-line p-0.5 hover:border-ink" onClick={(e) => { e.stopPropagation(); act.mutate("accept"); }}><Check size={12} /></button>
      <button title="Reject" className="rounded border border-line p-0.5 hover:border-ink" onClick={(e) => { e.stopPropagation(); act.mutate("reject"); }}><X size={12} /></button>
    </span>
  );
}

function Loaded({ org }: { org: Org }) {
  const company = org.units.find((u) => u.kind === "company")!;
  const [sel, setSel] = useState<string>(company.id);
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [armed, setArmed] = useState(false);
  const reset = useAct(() => post("/org/reset"));
  const acceptAll = useAct(() => post("/org/proposals/accept-all"));
  const scope = useAct((v: { nodeId: string; inScope: boolean }) => post("/org/scope", v));

  const kids = useMemo(() => {
    const m = new Map<string | null, OrgUnit[]>();
    for (const u of org.units) m.set(u.parentId, [...(m.get(u.parentId) ?? []), u]);
    return m;
  }, [org.units]);
  const unitsUnder = (id: string): OrgUnit[] => (kids.get(id) ?? []).flatMap((c) => (c.kind === "unit" ? [c] : c.kind === "product_line" ? [] : unitsUnder(c.id)));
  const selected = org.units.find((u) => u.id === sel) ?? company;
  const scoped = org.units.filter((u) => u.kind === "unit" && u.inScope);

  const row = (u: OrgUnit, depth: number) => {
    if (u.kind === "product_line") return null;
    const children = (kids.get(u.id) ?? []).filter((c) => c.kind !== "product_line");
    const below = u.kind === "unit" ? [u] : unitsUnder(u.id);
    const nIn = below.filter((b) => b.inScope).length;
    const isClosed = closed.has(u.id);
    const fns = org.functions.filter((f) => f.unitId === u.id);
    const facts = org.facts.filter((f) => f.unitId === u.id);
    const proposals = [...fns, ...facts, ...(kids.get(u.id) ?? [])].filter((x) => x.status === "proposed").length;
    const canScope = u.kind === "segment" || u.kind === "business" || u.kind === "unit";
    return (
      <div key={u.id}>
        <div onClick={() => setSel(u.id)} className={cx("flex cursor-pointer items-center gap-1.5 border-b border-line/60 py-1.5 pr-2 hover:bg-panel", sel === u.id && "bg-lav-soft hover:bg-lav-soft")} style={{ paddingLeft: 8 + depth * 18 }}>
          {children.length ? (
            <button onClick={(e) => { e.stopPropagation(); const c = new Set(closed); c.has(u.id) ? c.delete(u.id) : c.add(u.id); setClosed(c); }} className="text-ink-2">
              {isClosed ? <ChevronRight size={14} /> : <ChevronDown size={14} />}
            </button>
          ) : <span className="w-[14px]" />}
          {canScope ? (
            <input type="checkbox" className="accent-[#240032]" title="In scope of the assessment" checked={below.length > 0 && nIn === below.length}
              ref={(el) => { if (el) el.indeterminate = nIn > 0 && nIn < below.length; }}
              onClick={(e) => e.stopPropagation()} onChange={(e) => scope.mutate({ nodeId: u.id, inScope: e.target.checked })} />
          ) : <span className="w-[13px]" />}
          <span className={cx("min-w-0 truncate", u.kind === "company" || u.kind === "segment" ? "text-[14px]" : "text-[13px]", u.kind === "unit" && !u.inScope && "text-ink-2")}>{u.name}</span>
          <span className="eyebrow !text-[9.5px] !text-ink-3">{u.kind === "group" ? "company level" : u.kind}</span>
          <span className="ml-auto flex shrink-0 items-center gap-1.5 text-[11.5px] text-ink-2">
            {fns.length > 0 && <span>{fns.length} functions</span>}
            {facts.length > 0 && <span>· {facts.length} facts</span>}
            {proposals > 0 && <Chip tone="lav">{proposals} proposed</Chip>}
          </span>
        </div>
        {!isClosed && children.map((c) => row(c, depth + 1))}
      </div>
    );
  };

  return (
    <div className="@container p-5">
      <div className="flex flex-wrap items-center gap-3 pb-4">
        <div>
          <div className="eyebrow">Organisation</div>
          <div className="text-[20px] leading-tight">{company.name}</div>
        </div>
        <div className="flex-1" />
        {org.pending > 0 && (
          <div className="flex items-center gap-2 rounded-[6px] border border-lav bg-lav-soft px-2.5 py-1 text-[12.5px]">
            {org.pending} proposals from documents wait for review
            <Button size="sm" busy={acceptAll.isPending} onClick={() => acceptAll.mutate()}>Accept all</Button>
          </div>
        )}
        {armed
          ? <Button size="sm" busy={reset.isPending} onClick={() => reset.mutate()} onBlur={() => setArmed(false)}>Remove organisation and all results</Button>
          : <Button variant="ghost" size="sm" onClick={() => setArmed(true)}>Reset</Button>}
      </div>
      <ErrorNote error={scope.error ?? acceptAll.error} />

      {/* Two columns when there is room; one column (structure, detail, documents) beside the article text. */}
      <div className="grid grid-cols-1 gap-5 @min-[860px]:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] @min-[860px]:grid-rows-[auto_1fr]">
        <div>
          <SectionTitle right={<span className="text-[12px] text-ink-2">{scoped.length} business units in scope · tick a segment to scope all its units</span>}>Structure</SectionTitle>
          <div className="rounded-[10px] border border-line">{row(company, 0)}</div>
        </div>
        <div className="@min-[860px]:col-start-2 @min-[860px]:row-span-2 @min-[860px]:row-start-1">
          <Detail org={org} unit={selected} />
        </div>
        <div className="-mt-5 @min-[860px]:col-start-1 @min-[860px]:row-start-2">
          <Documents org={org} />
          <Catalogue org={org} />
        </div>
      </div>
    </div>
  );
}

function Documents({ org }: { org: Org }) {
  const demo = useQuery({ queryKey: ["demo-docs"], queryFn: () => get<Array<{ name: string; title: string }>>("/org/demo-docs"), staleTime: Infinity }).data ?? [];
  const load = useAct((body: { demo?: string; name?: string; text?: string }) => post<{ added: Record<string, number> }>("/org/documents", body));
  const file = useRef<HTMLInputElement>(null);
  const loaded = new Set(org.documents.map((d) => d.name));
  const rest = demo.filter((d) => !loaded.has(d.name));
  const loadAll = useAct(async () => { for (const d of rest) await post("/org/documents", { demo: d.name }); });
  return (
    <div className="mt-5">
      <SectionTitle right={
        <span className="flex gap-1.5">
          {rest.length > 1 && <Button size="sm" busy={loadAll.isPending} onClick={() => loadAll.mutate()}>Load all sample documents</Button>}
          <Button size="sm" onClick={() => file.current?.click()}><Upload size={12} /> Upload text or Markdown</Button>
          <input ref={file} type="file" accept=".md,.txt,.csv" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) load.mutate({ name: f.name, text: await f.text() }); e.target.value = ""; }} />
        </span>
      }>Internal documents</SectionTitle>
      <div className="rounded-[10px] border border-line">
        {demo.map((d) => (
          <div key={d.name} className="flex items-center gap-2 border-b border-line/60 px-3 py-1.5 last:border-0">
            <FileText size={14} className="shrink-0 text-ink-2" />
            <span className="min-w-0 flex-1 truncate text-[13px]">{d.title}<span className="mono ml-2 text-[10.5px] text-ink-3">{d.name}</span></span>
            {loaded.has(d.name) ? <Chip tone="mute">read</Chip> : <Button size="sm" busy={load.isPending && load.variables?.demo === d.name} onClick={() => load.mutate({ demo: d.name })}>Read with model</Button>}
          </div>
        ))}
        {org.documents.filter((d) => !demo.some((x) => x.name === d.name)).map((d) => (
          <div key={d.id} className="flex items-center gap-2 border-b border-line/60 px-3 py-1.5 last:border-0">
            <FileText size={14} className="text-ink-2" /><span className="flex-1 text-[13px]">{d.name}</span><Chip tone="mute">read</Chip>
          </div>
        ))}
      </div>
      <p className="mt-1.5 text-[11.5px] text-ink-3">The sample documents are illustrative and marked as such. What the model extracts arrives as proposals with the quoted passage; nothing is used by a check before a person accepts it.</p>
      <div className="mt-2"><ErrorNote error={load.error ?? loadAll.error} /></div>
    </div>
  );
}

function Catalogue({ org }: { org: Org }) {
  const [open, setOpen] = useState(false);
  if (!org.processes.length) return null;
  const groups = [...new Set(org.processes.map((p) => p.group))];
  return (
    <div className="mt-5">
      <button className="flex w-full items-center gap-1 pb-2" onClick={() => setOpen((o) => !o)}>
        {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
        <span className="eyebrow">Process catalogue · {org.processes.length} processes · {org.sops.length} SOPs</span>
      </button>
      {open && (
        <div className="rounded-[10px] border border-line">
          {groups.map((g) => (
            <div key={g}>
              <div className="eyebrow border-b border-line/60 bg-panel px-3 py-1">{g}</div>
              {org.processes.filter((p) => p.group === g).map((p) => {
                const sops = org.sops.filter((s) => s.processId === p.id);
                return (
                  <div key={p.id} className="flex items-center gap-2 border-b border-line/60 px-3 py-1 text-[12.5px] last:border-0" title={`${p.description}\n\nSOPs: ${sops.map((s) => `${s.id} ${s.title}`).join("; ") || "none"}`}>
                    <span className="mono w-12 shrink-0 text-[11px] text-ink-2">{p.id}</span>
                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                    <span className="shrink-0 text-[11.5px] text-ink-2">{p.source?.ownerFunction ?? p.ownerFunctionKey} · {sops.length} SOP{sops.length === 1 ? "" : "s"}</span>
                    {p.status === "proposed" && <Review kind="process" id={p.id} />}
                  </div>
                );
              })}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function Detail({ org, unit }: { org: Org; unit: OrgUnit }) {
  const isCompany = unit.kind === "company";
  const factUnit = isCompany || unit.kind === "group" ? null : unit.id;
  const facts = org.facts.filter((f) => (isCompany || unit.kind === "group" ? f.unitId === null || f.unitId === unit.id : f.unitId === unit.id));
  const fns = org.functions.filter((f) => f.unitId === unit.id);
  const lines = org.units.filter((u) => u.parentId === unit.id && u.kind === "product_line");
  const [text, setText] = useState("");
  const add = useAct(() => post("/org/facts", { unitId: factUnit, statement: text }));
  const remove = useAct((id: string) => del(`/org/facts/${id}`));
  const holdsFacts = unit.kind === "unit" || unit.kind === "group" || isCompany;

  return (
    <div>
      <SectionTitle>{unit.kind === "group" ? "Company level" : unit.kind}</SectionTitle>
      <div className="rounded-[10px] border border-line p-4">
        <div className="text-[17px] leading-tight">{unit.name}</div>
        {unit.note && <div className="mt-0.5 text-[12.5px] text-ink-2">{unit.note}</div>}
        <div className="mt-1 text-[11.5px] text-ink-3">{srcText(unit.source)}</div>

        {lines.length > 0 && (
          <>
            <div className="eyebrow mt-4 pb-1">Product lines</div>
            <div className="flex flex-wrap gap-1.5">
              {lines.map((l) => (
                <span key={l.id} className="flex items-center gap-1 rounded-[6px] border border-line px-2 py-0.5 text-[12.5px]" title={`${l.note}\n${srcText(l.source)}`}>
                  {l.name}{l.status === "proposed" && <Review kind="unit" id={l.id} />}
                </span>
              ))}
            </div>
          </>
        )}

        {(unit.kind === "unit" || unit.kind === "group") && (
          <>
            <div className="eyebrow mt-4 pb-1">Functions and owners</div>
            {fns.length ? fns.map((f) => (
              <div key={f.id} className="flex items-center gap-2 border-b border-line/60 py-1 text-[13px] last:border-0" title={srcText(f.source)}>
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="shrink-0 text-[12px] text-ink-2">{f.ownerName || "no owner named"}</span>
                <span className="mono shrink-0 text-[10.5px] text-ink-3">{org.processes.filter((p) => p.ownerFunctionKey === f.key).length} proc.</span>
                {f.status === "proposed" && <Review kind="function" id={f.id} />}
              </div>
            )) : <div className="text-[12.5px] text-ink-3">None yet. Read the functions document to add them.</div>}
          </>
        )}

        {holdsFacts && (
          <>
            <div className="eyebrow mt-4 pb-1">Company facts {isCompany || unit.kind === "group" ? "· company level" : "· this unit"}</div>
            <p className="pb-1.5 text-[11.5px] text-ink-3">A fact is a statement about the company. It is the only thing a verdict may cite.</p>
            {facts.map((f) => <FactRow key={f.id} fact={f} onRemove={() => remove.mutate(f.id)} />)}
            {!facts.length && <div className="text-[12.5px] text-ink-3">None yet.</div>}
            <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(undefined, { onSuccess: () => setText("") }); }}>
              <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a fact, for example: … are class IIb medical devices under the MDR" className="h-8 flex-1 rounded-[6px] border border-line px-2 text-[13px] outline-none focus:border-ink" />
              <Button size="md" busy={add.isPending} disabled={!text.trim()}><Plus size={13} /> Add</Button>
            </form>
            <ErrorNote error={add.error} />
            {isCompany && <RegulationFactGroups company={unit.name} />}
          </>
        )}
        {!holdsFacts && <Empty title="Select a business unit">Functions, owners and facts are kept per business unit and for the company level.</Empty>}
      </div>
    </div>
  );
}

function FactRow({ fact, onRemove }: { fact: Fact; onRemove: () => void }) {
  return (
    <div className="group flex items-start gap-2 border-b border-line/60 py-1.5 text-[13px] last:border-0" title={srcText(fact.source)}>
      <span className="mono mt-px shrink-0 rounded-[4px] border border-line px-1 text-[10.5px] text-ink-2">{fact.id}</span>
      <span className="min-w-0 flex-1">{fact.source.type === "answer" && fact.source.question && <span className="text-ink-2">{fact.source.question} </span>}{fact.statement}</span>
      {fact.status === "proposed" ? <Review kind="fact" id={fact.id} /> : (
        <button title="Remove this fact" onClick={onRemove} className="invisible shrink-0 rounded p-0.5 text-ink-3 hover:text-ink group-hover:visible"><Trash2 size={13} /></button>
      )}
    </div>
  );
}
