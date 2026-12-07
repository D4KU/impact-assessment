import { Fragment, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, ChevronRight, FileText, Pencil, Plus, Trash2, Upload, X } from "lucide-react";
import { createPortal } from "react-dom";
import { del, get, patch, post, type Fact, type Org, type OrgUnit, type Source } from "../api";
import { useAct, useOrg } from "../hooks";
import { Button, Chip, cx, Empty, ErrorNote, Modal, SectionTitle, Spinner } from "./ui";
import { useQuery } from "@tanstack/react-query";
import { RegulationFactGroups } from "./RegulationFacts";

/** Tab 1: the company context. The model drafts from documents, a person accepts and scopes. Nothing is locked: a check reads it as it stands. */
export function OrgTab() {
  const org = useOrg();
  if (!org.data) return <div className="p-6"><Spinner /></div>;
  if (!org.data.units.length) return <StructureStep />;
  return <Loaded org={org.data} />;
}

/**
 * The first step: a file that describes the company's structure. The card for internal documents is shown below it
 * but stays off until the structure exists, because documents refer to business units by name.
 */
function StructureStep() {
  const structures = useQuery({ queryKey: ["demo-structure"], queryFn: () => get<Array<{ name: string; title: string }>>("/org/demo-structure"), staleTime: Infinity }).data ?? [];
  const docs = useQuery({ queryKey: ["demo-docs"], queryFn: () => get<Array<{ name: string; title: string }>>("/org/demo-docs"), staleTime: Infinity }).data ?? [];
  const load = useAct((body: { demo?: string; name?: string; text?: string }) => post("/org/structure", body));
  const removeStructure = useAct((name: string) => del(`/org/demo-structure/${encodeURIComponent(name)}`));
  const removeDoc = useAct((name: string) => del(`/org/demo-docs/${encodeURIComponent(name)}`));
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="mx-auto max-w-2xl px-6 py-12">
      <div className="eyebrow">Step 1 · Organisation</div>
      <h2 className="mt-2 text-[24px] leading-tight">Start with the company structure</h2>
      <p className="mt-2 text-[13.5px] text-ink-2">
        A file that names the company, its segments, businesses and business units. Internal documents come after it and add functions, owners, processes and SOPs, because they refer to business units by name.
      </p>

      <div className="mt-6">
        <SectionTitle right={
          <span>
            <Button size="sm" onClick={() => file.current?.click()}><Upload size={12} /> Upload text or Markdown</Button>
            <input ref={file} type="file" accept=".md,.txt" hidden onChange={async (e) => { const f = e.target.files?.[0]; if (f) load.mutate({ name: f.name, text: await f.text() }); e.target.value = ""; }} />
          </span>
        }>Company structure</SectionTitle>
        <div className="rounded-[10px] border border-line">
          {structures.map((s) => (
            <div key={s.name} className="flex items-center gap-2 px-3 py-1.5">
              <FileText size={14} className="shrink-0 text-ink-2" />
              <span className="min-w-0 flex-1 truncate text-[13px]">{s.title}<span className="mono ml-2 text-[10.5px] text-ink-3">{s.name}</span></span>
              <Button size="sm" variant="primary" busy={load.isPending && load.variables?.demo === s.name} onClick={() => load.mutate({ demo: s.name })}>Import</Button>
              <button title="Remove this entry" onClick={() => removeStructure.mutate(s.name)} className="rounded border border-line p-0.5 text-ink-2 hover:border-ink hover:text-ink"><X size={12} /></button>
            </div>
          ))}
          {!structures.length && <div className="px-3 py-2 text-[13px] text-ink-3">No file linked. Upload one.</div>}
        </div>
        <div className="mt-2"><ErrorNote error={load.error ?? removeStructure.error} /></div>
      </div>

      <div className="mt-8 opacity-50" aria-disabled="true">
        <SectionTitle right={<Button size="sm" disabled><Upload size={12} /> Upload text or Markdown</Button>}>Internal documents</SectionTitle>
        <div className="rounded-[10px] border border-line">
          {docs.map((d) => (
            <div key={d.name} className="flex items-center gap-2 border-b border-line/60 px-3 py-1.5 last:border-0">
              <FileText size={14} className="shrink-0 text-ink-2" />
              <span className="min-w-0 flex-1 truncate text-[13px]">{d.title}<span className="mono ml-2 text-[10.5px] text-ink-3">{d.name}</span></span>
              <Button size="sm" disabled>Import</Button>
              <button title="Remove this entry" onClick={() => removeDoc.mutate(d.name)} className="rounded border border-line p-0.5 text-ink-2 hover:border-ink hover:text-ink"><X size={12} /></button>
            </div>
          ))}
          {!docs.length && <div className="px-3 py-2 text-[13px] text-ink-3">No document linked. Upload one once the company structure is read.</div>}
        </div>
        <p className="mt-1.5 text-[11.5px] text-ink-3">Available once the company structure has been read.</p>
        <div className="mt-2"><ErrorNote error={removeDoc.error} /></div>
      </div>
    </div>
  );
}

const srcText = (s: Source) =>
  s?.type === "public" ? `Public source${s.asOf ? `, as of ${s.asOf}` : ""}: ${s.ref ?? ""}` : s?.type === "document" ? `From ${s.ref}${s.quote ? `: “${s.quote}”` : ""}` : s?.type === "answer" ? `Answer by ${s.by} to: ${s.question}` : s?.type === "manual" ? `Entered by ${s.ref}` : "";

/**
 * Accept, edit or reject one proposal. Editing keeps it a proposal: the person corrects the wording first and accepts
 * after, or uses "Save and accept" in the editor. `item` is the row itself, so the editor starts from what the model wrote.
 */
function Review({ kind, id, item }: { kind: string; id: string; item: any }) {
  const [editing, setEditing] = useState(false);
  const act = useAct((action: "accept" | "reject") => post(`/org/proposals/${kind}/${encodeURIComponent(id)}`, { action }));
  // the company and its group node are the frame of everything else: they can be corrected and accepted, not rejected
  const canReject = item?.kind !== "company" && item?.kind !== "group";
  const wide = kind === "unit" && (item?.kind === "segment" || item?.kind === "business" || item?.kind === "unit");
  return (
    <span className="ml-auto flex shrink-0 items-center gap-1">
      <Chip tone="lav">proposed</Chip>
      {item?.source?.editedBy && <Chip tone="mute" title={`Corrected by ${item.source.editedBy}`}>edited</Chip>}
      <button title="Edit before accepting" className="rounded border border-line p-0.5 hover:border-ink" onClick={(e) => { e.stopPropagation(); setEditing(true); }}><Pencil size={12} /></button>
      <button title="Accept" className="rounded border border-line p-0.5 hover:border-ink" onClick={(e) => { e.stopPropagation(); act.mutate("accept"); }}><Check size={12} /></button>
      {canReject && (
        <button title={wide ? "Reject: removes this node and everything below it" : "Reject"} className="rounded border border-line p-0.5 hover:border-ink" onClick={(e) => { e.stopPropagation(); act.mutate("reject"); }}><X size={12} /></button>
      )}
      {editing && createPortal(<EditProposal kind={kind} item={item} onClose={() => setEditing(false)} />, document.body)}
    </span>
  );
}

type Field = { name: string; label: string; value: string; required?: boolean; multiline?: boolean; list?: boolean; hint?: string };

const UNIT_KIND: Record<string, string> = { company: "Company", group: "Company level", segment: "Segment", business: "Business", unit: "Business unit", product_line: "Product line" };

/** What a person may correct on each kind of proposal. Codes and ids stay as they are. */
function editFields(kind: string, item: any): { title: string; fields: Field[] } {
  switch (kind) {
    case "unit": {
      const fields: Field[] = [
        { name: "name", label: "Name", value: item.name, required: true },
        { name: "note", label: item.kind === "product_line" ? "Description" : "Note", value: item.note ?? "", multiline: item.kind === "product_line" },
      ];
      if (item.kind === "unit") fields.push({ name: "aliases", label: "Other names", value: (item.source?.aliases ?? []).join(", "), list: true, hint: "Names or abbreviations that documents use for this unit, separated by commas. Documents are matched to units by these." });
      return { title: UNIT_KIND[item.kind] ?? "Structure", fields };
    }
    case "function":
      return { title: "Function", fields: [
        { name: "name", label: "Function", value: item.name, required: true },
        { name: "ownerName", label: "Owner", value: item.ownerName ?? "" },
      ] };
    case "process":
      return { title: `Process ${item.id}`, fields: [
        { name: "name", label: "Name", value: item.name, required: true },
        { name: "group", label: "Group", value: item.group ?? "" },
        { name: "description", label: "Description", value: item.description ?? "", multiline: true },
        { name: "ownerFunction", label: "Owner function", value: item.source?.ownerFunction ?? item.ownerFunctionKey ?? "", required: true },
      ] };
    case "sop":
      return { title: `SOP ${item.id}`, fields: [
        { name: "title", label: "Title", value: item.title, required: true },
        { name: "processId", label: "Process code", value: item.processId ?? "", required: true },
      ] };
    default:
      return { title: `Fact ${item.id}`, fields: [{ name: "statement", label: "Statement", value: item.statement, required: true, multiline: true, hint: "A statement about the company. It is the only thing a verdict may cite." }] };
  }
}

function EditProposal({ kind, item, onClose }: { kind: string; item: any; onClose: () => void }) {
  const { title, fields } = editFields(kind, item);
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(fields.map((f) => [f.name, f.value])));
  const origin = srcText(item.source);
  const body = () => Object.fromEntries(fields.map((f) => [f.name, f.list ? values[f.name]!.split(/[;,]/).map((s) => s.trim()).filter(Boolean) : values[f.name]]));
  const save = useAct(async (accept: boolean) => {
    await patch(`/org/proposals/${kind}/${encodeURIComponent(item.id)}`, body());
    if (accept) await post(`/org/proposals/${kind}/${encodeURIComponent(item.id)}`, { action: "accept" });
  });
  const valid = fields.every((f) => !f.required || values[f.name]!.trim());
  const run = (accept: boolean) => save.mutate(accept, { onSuccess: onClose });
  const input = "w-full rounded-[6px] border border-line bg-paper px-2 text-[13px] outline-none focus:border-ink";
  return (
    <Modal title={<span>Edit proposal <span className="text-ink-2">· {title}</span></span>} onClose={onClose}>
      <form className="flex flex-col gap-3" onSubmit={(e) => { e.preventDefault(); if (valid) run(false); }}>
        {origin && <div className="rounded-[6px] bg-panel px-2.5 py-1.5 text-[12px] text-ink-2">{origin}</div>}
        {fields.map((f, i) => (
          <label key={f.name} className="block">
            <span className="eyebrow block pb-1">{f.label}</span>
            {f.multiline
              ? <textarea autoFocus={i === 0} rows={3} value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} className={cx(input, "py-1")} />
              : <input autoFocus={i === 0} value={values[f.name]} onChange={(e) => setValues({ ...values, [f.name]: e.target.value })} className={cx(input, "h-8")} />}
            {f.hint && <span className="mt-1 block text-[11.5px] text-ink-3">{f.hint}</span>}
          </label>
        ))}
        <div className="flex flex-wrap gap-1.5">
          <Button variant="primary" type="button" busy={save.isPending && save.variables === true} disabled={!valid || save.isPending} onClick={() => run(true)}>Save and accept</Button>
          <Button busy={save.isPending && save.variables === false} disabled={!valid || save.isPending}>Save, keep as proposal</Button>
          <Button variant="ghost" type="button" onClick={onClose}>Cancel</Button>
        </div>
        <ErrorNote error={save.error} />
      </form>
    </Modal>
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
            {org.pending} proposals wait for review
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
  const removeDoc = useAct((id: string) => del(`/org/documents/${id}`));
  const removeDemo = useAct((name: string) => del(`/org/demo-docs/${encodeURIComponent(name)}`));
  const file = useRef<HTMLInputElement>(null);
  const imported = org.documents;
  const rest = demo.filter((d) => !imported.some((x) => x.name === d.name));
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
        {imported.map((d) => {
          const sample = demo.find((x) => x.name === d.name);
          return (
            <div key={d.id} className="flex items-center gap-2 border-b border-line/60 px-3 py-1.5 last:border-0">
              <FileText size={14} className="shrink-0 text-ink-2" />
              <span className="min-w-0 flex-1 truncate text-[13px]">{sample?.title ?? d.name}{sample && <span className="mono ml-2 text-[10.5px] text-ink-3">{d.name}</span>}</span>
              <Chip tone="mute">read</Chip>
              <button title="Remove this entry" onClick={() => removeDoc.mutate(d.id)} className="rounded border border-line p-0.5 text-ink-2 hover:border-ink hover:text-ink"><X size={12} /></button>
            </div>
          );
        })}
        {rest.map((d) => (
          <div key={d.name} className="flex items-center gap-2 border-b border-line/60 px-3 py-1.5 last:border-0">
            <FileText size={14} className="shrink-0 text-ink-2" />
            <span className="min-w-0 flex-1 truncate text-[13px]">{d.title}<span className="mono ml-2 text-[10.5px] text-ink-3">{d.name}</span></span>
            <Button size="sm" busy={load.isPending && load.variables?.demo === d.name} onClick={() => load.mutate({ demo: d.name })}>Import</Button>
            <button title="Remove this entry" onClick={() => removeDemo.mutate(d.name)} className="rounded border border-line p-0.5 text-ink-2 hover:border-ink hover:text-ink"><X size={12} /></button>
          </div>
        ))}
        {!imported.length && !rest.length && <div className="px-3 py-2 text-[13px] text-ink-3">No document linked. Upload one.</div>}
      </div>
      <p className="mt-1.5 text-[11.5px] text-ink-3">The sample documents are illustrative and marked as such. What the model extracts arrives as proposals with the quoted passage; nothing is used by a check before a person accepts it.</p>
      <div className="mt-2"><ErrorNote error={load.error ?? loadAll.error ?? removeDoc.error ?? removeDemo.error} /></div>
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
                  <Fragment key={p.id}>
                    <div className="flex items-center gap-2 border-b border-line/60 px-3 py-1 text-[12.5px] last:border-0" title={`${p.description}\n\nSOPs: ${sops.map((s) => `${s.id} ${s.title}`).join("; ") || "none"}`}>
                      <span className="mono w-12 shrink-0 text-[11px] text-ink-2">{p.id}</span>
                      <span className="min-w-0 flex-1 truncate">{p.name}</span>
                      <span className="shrink-0 text-[11.5px] text-ink-2">{p.source?.ownerFunction ?? p.ownerFunctionKey} · {sops.length} SOP{sops.length === 1 ? "" : "s"}</span>
                      {p.status === "proposed" && <Review kind="process" id={p.id} item={p} />}
                    </div>
                    {sops.filter((s) => s.status === "proposed").map((s) => (
                      <div key={s.id} className="flex items-center gap-2 border-b border-line/60 py-1 pl-9 pr-3 text-[12px]" title={srcText(s.source)}>
                        <span className="mono w-16 shrink-0 text-[10.5px] text-ink-3">{s.id}</span>
                        <span className="min-w-0 flex-1 truncate">{s.title}</span>
                        <Review kind="sop" id={s.id} item={s} />
                      </div>
                    ))}
                  </Fragment>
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
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1 text-[17px] leading-tight">{unit.name}</div>
          {unit.status === "proposed" && <Review kind="unit" id={unit.id} item={unit} />}
        </div>
        {unit.note && <div className="mt-0.5 text-[12.5px] text-ink-2">{unit.note}</div>}
        <div className="mt-1 text-[11.5px] text-ink-3">{srcText(unit.source)}</div>

        {lines.length > 0 && (
          <>
            <div className="eyebrow mt-4 pb-1">Product lines</div>
            <div className="flex flex-wrap gap-1.5">
              {lines.map((l) => (
                <span key={l.id} className="flex items-center gap-1 rounded-[6px] border border-line px-2 py-0.5 text-[12.5px]" title={`${l.note}\n${srcText(l.source)}`}>
                  {l.name}{l.status === "proposed" && <Review kind="unit" id={l.id} item={l} />}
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
                {f.status === "proposed" && <Review kind="function" id={f.id} item={f} />}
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
      {fact.status === "proposed" ? <Review kind="fact" id={fact.id} item={fact} /> : (
        <button title="Remove this fact" onClick={onRemove} className="invisible shrink-0 rounded p-0.5 text-ink-3 hover:text-ink group-hover:visible"><Trash2 size={13} /></button>
      )}
    </div>
  );
}
