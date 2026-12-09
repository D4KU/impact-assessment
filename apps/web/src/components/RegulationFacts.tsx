import { useEffect, useRef, useState } from "react";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { del, patch, post, type RegulationFact } from "../api";
import { useAct, useApp, useRegulations, useScope } from "../hooks";
import { Button, cx, ErrorNote, FactChip } from "./ui";

/**
 * What the company is under one regulation, as plain sentences ("is a provider through …").
 * They live with the other company facts in the Organisation tab, in a group per regulation, because they are
 * conclusions about that regulation and not observations about the company. The Overview tab only points here.
 */
export function RegulationFactGroups({ company }: { company: string }) {
  const regs = (useRegulations().data ?? []).filter((r) => r.scoped);
  return <>{regs.map((r) => <Group key={r.id} regId={r.id} name={r.shortTitle} company={company} />)}</>;
}

function Group({ regId, name, company }: { regId: string; name: string; company: string }) {
  const app = useApp();
  const scope = useScope(regId).data;
  const [text, setText] = useState("");
  const add = useAct(() => post("/org/facts", { regulationId: regId, statement: text }));
  const box = useRef<HTMLDivElement>(null);
  const loaded = !!scope && !scope.none;
  const focused = app.orgFocus === regId;
  // arriving from the Overview tab: bring the group into view and mark it for a moment
  useEffect(() => {
    if (!focused || !loaded) return;
    box.current?.scrollIntoView({ block: "center", behavior: "smooth" });
    const t = setTimeout(() => app.setOrgFocus(null), 2500);
    return () => clearTimeout(t);
  }, [focused, loaded]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!loaded) return null;

  return (
    <div ref={box} className={cx("-mx-2 mt-4 rounded-[8px] px-2 pb-1 transition-colors duration-700", focused && "bg-lav-soft")}>
      <div className="eyebrow pb-1 pt-1.5">Under the {name}</div>
      <p className="pb-1.5 text-[11.5px] text-ink-3">
        What the facts above mean under this regulation. The model derives these sentences from the scope and definition articles, and every article check reads them. Correct one if it is wrong.
      </p>
      {scope.facts.map((f) => <RegulationFactRow key={f.id} fact={f} />)}
      {!scope.facts.length && <div className="py-1 text-[12.5px] text-ink-3">The company facts do not yet say how {company} falls under this regulation. See the open questions in the Overview tab, or add a statement.</div>}
      <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) add.mutate(undefined, { onSuccess: () => setText("") }); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder={`Add a statement, for example: ${company} is also an importer`} className="h-8 flex-1 rounded-[6px] border border-line bg-paper px-2 text-[13px] outline-none focus:border-ink" />
        <Button size="md" busy={add.isPending} disabled={!text.trim()}><Plus size={13} /> Add</Button>
      </form>
      <p className="mt-1.5 text-[11.5px] text-ink-3">
        {scope.outdated
          ? "Company facts changed since these were derived. The next check derives them again first; what a person wrote or corrected stays."
          : `Derived by ${scope.provider} · ${scope.model}. A change here marks the articles of this regulation for a re-check.`}
      </p>
      <ErrorNote error={add.error} />
    </div>
  );
}

function RegulationFactRow({ fact }: { fact: RegulationFact }) {
  const [draft, setDraft] = useState<string | null>(null);
  const save = useAct(() => patch(`/org/facts/${fact.id}`, { statement: draft }));
  const remove = useAct(() => del(`/org/facts/${fact.id}`));
  return (
    <div className="group flex items-start gap-2 border-b border-line/60 py-1.5 text-[13px] last:border-0">
      <span className="mono mt-px shrink-0 rounded-[4px] border border-line bg-paper px-1 text-[10.5px] text-ink-2">{fact.id}</span>
      {draft === null ? (
        <div className="min-w-0 flex-1">
          <div>{fact.statement}</div>
          {(fact.basedOn.length > 0 || fact.by) && (
            <div className="mt-0.5 flex flex-wrap items-center gap-1 text-[11.5px] text-ink-3">
              {fact.by ? <span>Set by {fact.by}</span> : <span>{fact.articleRef ? `${fact.articleRef}, from` : "From"}</span>}
              {!fact.by && fact.basedOn.slice(0, 5).map((b) => <FactChip key={b.id} fact={b} />)}
              {!fact.by && fact.basedOn.length > 5 && <span>and {fact.basedOn.length - 5} more</span>}
            </div>
          )}
        </div>
      ) : (
        <form className="flex min-w-0 flex-1 flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); if (draft.trim()) save.mutate(undefined, { onSuccess: () => setDraft(null) }); }}>
          <textarea autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} rows={3} className="w-full rounded-[6px] border border-ink bg-paper px-2 py-1 text-[13px] outline-none" />
          <div className="flex gap-1.5"><Button size="sm" variant="primary" busy={save.isPending} disabled={!draft.trim()}>Save</Button><Button size="sm" variant="ghost" type="button" onClick={() => setDraft(null)}>Cancel</Button></div>
          <ErrorNote error={save.error} />
        </form>
      )}
      {draft === null && (
        <span className="invisible flex shrink-0 gap-0.5 group-hover:visible">
          <button title="Correct this statement" onClick={() => setDraft(fact.statement)} className="rounded p-0.5 text-ink-3 hover:text-ink"><Pencil size={13} /></button>
          <button title="Remove this statement" onClick={() => remove.mutate()} className="rounded p-0.5 text-ink-3 hover:text-ink"><Trash2 size={13} /></button>
        </span>
      )}
    </div>
  );
}
