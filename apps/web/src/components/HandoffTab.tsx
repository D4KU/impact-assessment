import { useState } from "react";
import { Copy, Download, FolderPlus, Mail } from "lucide-react";
import { getUser, post, type Handoff } from "../api";
import { useAct, useApp, useHandoff, useMe, useRegulations } from "../hooks";
import { Button, Chip, cx, Empty, ErrorNote, Modal, Segmented, Spinner } from "./ui";

type Draft = { toName: string; toFunction: string; subject: string; body: string };
type Project = { name: string; regulation: string; process: { id: string; name: string }; sections: string[]; sops: Array<{ id: string; title: string }>; units: string[]; processScope: string };

/** Tab 3: what leaves the assessment. Who has to look at what, and which SOPs go on to the detailed assessment. */
export function HandoffTab() {
  const app = useApp();
  const checked = !!useRegulations().data?.find((r) => r.id === app.regId)?.run;
  const q = useHandoff(app.regId, checked);
  const [view, setView] = useState<"function" | "process">("function");
  const lead = !!useMe().data?.lead;

  if (!checked) return <div className="p-6"><Empty title="Nothing to hand off yet">Run the check for this regulation first.</Empty></div>;
  if (q.error) return <div className="p-6"><ErrorNote error={q.error} /></div>;
  if (!q.data) return <div className="p-6"><Spinner /></div>;
  const h = q.data;
  const stat = (n: number | string, label: string) => (
    <div className="flex-1 rounded-[10px] border border-line px-3 py-2">
      <div className="text-[20px] leading-tight">{n}</div>
      <div className="eyebrow !text-[9.5px]">{label}</div>
    </div>
  );
  return (
    <div className="p-4">
      <div className="flex items-start gap-3 pb-3">
        <div className="min-w-0 flex-1">
          <div className="eyebrow">Hand-off · {h.regulation.shortTitle}</div>
          <div className="text-[16px] leading-tight">{h.company}{h.scopeName ? ` · ${h.scopeName}` : ""}</div>
        </div>
        {lead && <a href={`/api/regulations/${app.regId}/export.xlsx?user=${getUser()}`} className="inline-flex h-8.5 items-center gap-1.5 rounded-[6px] border border-ink bg-ink px-3 text-[13.5px] text-white hover:border-pink hover:bg-pink hover:text-ink">
          <Download size={14} /> Export Excel
        </a>}
      </div>
      <div className="flex gap-2 pb-2">
        {stat(h.counts.applies, "Articles apply")}
        {stat(h.functions.length, "Functions involved")}
        {stat(h.processes.length, "Processes affected")}
        {stat(h.sopCount, "SOPs to assess")}
      </div>
      {(h.counts.verified < h.counts.total || h.openQuestions > 0 || h.counts.unchecked > 0) && (
        <div className="mb-3 rounded-[6px] border border-warn/30 bg-warn-soft px-2.5 py-1.5 text-[12.5px] text-warn">
          Not final: {h.counts.verified} of {h.counts.total} articles verified by a person{h.counts.unchecked ? `, ${h.counts.unchecked} not checked` : ""}{h.openQuestions ? `, ${h.openQuestions} open questions` : ""}. The export says so on every row.
        </div>
      )}
      <div className="pb-3">
        <Segmented value={view} onChange={setView} options={[
          { value: "function", label: "By function" },
          { value: "process", label: "By process and SOP" },
        ]} />
      </div>
      {view === "function" && <ByFunction h={h} lead={lead} />}
      {view === "process" && <ByProcess h={h} lead={lead} />}
    </div>
  );
}

function ArticleChips({ items }: { items: Array<{ id: string; label: string; title: string; lead?: boolean }> }) {
  const app = useApp();
  return (
    <div className="flex flex-wrap gap-1">
      {items.map((a) => <Chip key={a.id} tone={a.lead ? "lav" : "plain"} title={`${a.label} ${a.title}${a.lead ? " (lead)" : ""}`} onClick={() => app.openArticle(a.id)}>{a.label.replace("Article ", "Art. ")}</Chip>)}
    </div>
  );
}

function ByFunction({ h, lead }: { h: Handoff; lead: boolean }) {
  const app = useApp();
  const [draft, setDraft] = useState<Draft | null>(null);
  const make = useAct((functionId: string) => post<Draft>(`/regulations/${app.regId}/handoff/draft`, { functionId }));
  const [copied, setCopied] = useState(false);
  if (!h.functions.length) return <Empty title="No function is involved yet">{lead ? "Run the article check first." : "No article reaches your function."}</Empty>;
  const units = [...new Set(h.functions.map((f) => f.unitName))];
  return (
    <div>
      <ErrorNote error={make.error} />
      {units.map((u) => (
        <div key={u} className="mb-4">
          <div className="eyebrow pb-1.5">{u}</div>
          <div className="rounded-[10px] border border-line">
            {h.functions.filter((f) => f.unitName === u).sort((a, b) => b.items.length - a.items.length).map((f) => (
              <div key={f.functionId} className="border-b border-line/60 p-3 last:border-0">
                <div className="flex items-center gap-2">
                  <span className="text-[13.5px]">{f.name}</span>
                  <span className="text-[12px] text-ink-2">{f.ownerName || "no owner named"}</span>
                  <span className="flex-1" />
                  <span className="text-[12px] text-ink-2">{f.items.length} articles · leads {f.leadCount}</span>
                  {lead && <Button size="sm" busy={make.isPending && make.variables === f.functionId} onClick={() => make.mutate(f.functionId, { onSuccess: (d) => { setCopied(false); setDraft(d); } })}><Mail size={12} /> Draft message</Button>}
                </div>
                <div className="mt-1.5"><ArticleChips items={f.items} /></div>
                {f.questions.length > 0 && <div className="mt-1.5 text-[12px] text-ink-2">{f.questions.length} open question{f.questions.length > 1 ? "s" : ""} for this function</div>}
              </div>
            ))}
          </div>
        </div>
      ))}
      <p className="text-[11.5px] text-ink-3">Lavender chips mark the articles a function leads on; the others it contributes to.</p>
      {draft && (
        <Modal title={`Message to ${draft.toName}`} onClose={() => setDraft(null)}>
          <div className="eyebrow pb-1">To</div>
          <div className="pb-3 text-[13px]">{draft.toName} · {draft.toFunction}</div>
          <div className="eyebrow pb-1">Subject</div>
          <input value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} className="mb-3 h-8 w-full rounded-[6px] border border-line px-2 text-[13px] outline-none focus:border-ink" />
          <div className="eyebrow pb-1">Message · drafted by the model. The app sends nothing: copy it into your own mail</div>
          <textarea value={draft.body} onChange={(e) => setDraft({ ...draft, body: e.target.value })} rows={14} className="w-full rounded-[6px] border border-line p-2 text-[13px] leading-relaxed outline-none focus:border-ink" />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDraft(null)}>Close</Button>
            <Button variant="primary" onClick={() => { void navigator.clipboard?.writeText(`${draft.subject}\n\n${draft.body}`); setCopied(true); }}><Copy size={13} /> {copied ? "Copied" : "Copy subject and message"}</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function ByProcess({ h, lead }: { h: Handoff; lead: boolean }) {
  const app = useApp();
  const [project, setProject] = useState<Project | null>(null);
  const make = useAct((processId: string) => post<Project>(`/regulations/${app.regId}/handoff/project`, { processId }));
  if (!h.processes.length) return <Empty title="No process is affected yet">Run the article check first.</Empty>;
  return (
    <div>
      <p className="pb-2 text-[12.5px] text-ink-2">Each affected process with its SOPs is a candidate for a Detailed SOP Compliance Assessment: these articles against these procedures, requirement by requirement.</p>
      <ErrorNote error={make.error} />
      {h.processes.map((p) => (
        <div key={p.id} className="mb-2 rounded-[10px] border border-line p-3">
          <div className="flex items-center gap-2">
            <span className="mono text-[11px] text-ink-2">{p.id}</span>
            <span className="text-[13.5px]">{p.name}</span>
            <span className="flex-1" />
            <span className="shrink-0 text-[12px] text-ink-2">{p.articles.length} articles · {p.sops.length} SOP{p.sops.length === 1 ? "" : "s"}</span>
            {lead && <Button size="sm" busy={make.isPending && make.variables === p.id} onClick={() => make.mutate(p.id, { onSuccess: setProject })}><FolderPlus size={12} /> Prepare project</Button>}
          </div>
          <div className="mt-0.5 text-[12px] text-ink-2">{p.functions.join(", ")} · {p.units.join(", ")}</div>
          <div className="mt-1.5"><ArticleChips items={p.articles} /></div>
          <div className={cx("mt-1.5 flex flex-wrap gap-1", !p.sops.length && "text-[12px] text-ink-3")}>
            {p.sops.length ? p.sops.map((s) => <span key={s.id} className="rounded-[4px] bg-panel-2 px-1.5 py-0.5 text-[11.5px]" title={s.title}><span className="mono text-[10.5px] text-ink-2">{s.id}</span> {s.title}</span>) : "No SOP is linked to this process in the SOP index."}
          </div>
        </div>
      ))}
      {project && (
        <Modal title="Detailed SOP Compliance Assessment: project proposal" onClose={() => setProject(null)}>
          <p className="pb-3 text-[12.5px] text-ink-2">These are the fields the detailed assessment asks for when a project is created. The prototype prepares them; creating the project there is an integration step.</p>
          {([["Project name", project.name], ["Regulation", project.regulation], ["Process scope · drafted by the model", project.processScope]] as const).map(([k, v]) => (
            <div key={k} className="pb-3"><div className="eyebrow pb-1">{k}</div><div className="rounded-[6px] border border-line bg-panel px-2.5 py-1.5 text-[13px]">{v}</div></div>
          ))}
          <div className="eyebrow pb-1">Regulation sections to assess ({project.sections.length})</div>
          <div className="mb-3 flex flex-wrap gap-1">{project.sections.map((s) => <span key={s} className="rounded-[4px] bg-panel-2 px-1.5 py-0.5 text-[11.5px]">{s}</span>)}</div>
          <div className="eyebrow pb-1">SOPs to upload ({project.sops.length})</div>
          <div className="text-[13px]">{project.sops.length ? project.sops.map((s) => <div key={s.id}><span className="mono text-[11px] text-ink-2">{s.id}</span> {s.title}</div>) : <span className="text-ink-3">None linked.</span>}</div>
          <div className="mt-4 flex justify-end gap-2">
            <Button onClick={() => navigator.clipboard?.writeText(JSON.stringify(project, null, 2))}>Copy as JSON</Button>
            <Button variant="primary" onClick={() => setProject(null)}>Done</Button>
          </div>
        </Modal>
      )}
    </div>
  );
}
