import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Pencil, ShieldCheck } from "lucide-react";
import { nodePath, post, type VerdictTexts, type VerdictVersion } from "../api";
import { useAct, useApp, useStatus, useVerdictTexts } from "../hooks";
import { LetterBadge } from "./Library";
import { Button, Chip, cx, Empty, ErrorNote, Spinner } from "./ui";

/**
 * Tab 2: the final verdict of one article next to its text, as the export writes it. The text is a stack of versions:
 * the model's proposal at the bottom, every edit a new card on top. Only the newest card can be edited, and only by
 * someone who may sign the article off; older cards are read-only for everyone. Each card marks what changed against
 * the version below it. The layered check behind the verdict is the Check tab, kept as the detail view.
 */
export function VerdictTab() {
  const app = useApp();
  const q = useVerdictTexts(app.nodeId);
  const run = useStatus(app.regId).data?.run;
  const running = run?.status === "running";

  if (!app.nodeId) return <div className="p-4"><Empty title="Select an article">Pick an article or annex in the table of contents. Its text appears on the left and the final verdict here.</Empty></div>;
  if (!q.data) return <div className="p-6"><Spinner /></div>;
  const v = q.data;
  return (
    <div className="p-4">
      <div className="flex items-start gap-2 pb-3">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 text-[16px] leading-tight">{v.label} {v.checked && <LetterBadge letter={v.letter} />}</div>
          <div className="truncate text-[13px] text-ink-2">{v.title}</div>
        </div>
        {v.verified && <span className="flex h-7 items-center gap-1 text-[12px] text-ink-2" title="Verified in the Check tab"><ShieldCheck size={13} /> Verified by {v.verified.by}</span>}
        <Button size="sm" variant="ghost" onClick={() => app.setTab("check")} title="The check behind this verdict: company, units, functions and processes">Details in Check <ChevronRight size={13} /></Button>
      </div>
      {!v.checked || !v.versions.length ? (
        <Empty title={running ? "The check is running" : "Not checked yet"}>
          {running ? "The model's proposal for this article appears here once the run has passed it." : "Once this article has been checked, the model's proposal for its verdict appears here."}
        </Empty>
      ) : <VersionStack data={v} />}
    </div>
  );
}

function VersionStack({ data }: { data: VerdictTexts }) {
  const latest = data.versions[0];
  const [open, setOpen] = useState<Set<number>>(() => new Set([latest.version]));
  // a new version on top (an edit, a new proposal, another article) opens that one and folds the rest
  useEffect(() => { setOpen(new Set([latest.version])); }, [data.regNodeId, latest.version]);
  const toggle = (n: number) => setOpen((s) => { const t = new Set(s); if (t.has(n)) t.delete(n); else t.add(n); return t; });
  return (
    <div className="space-y-2">
      {data.versions.map((v, i) => (
        <VersionCard key={`${data.regNodeId}:${v.version}`} regNodeId={data.regNodeId} v={v} prev={data.versions[i + 1]} latest={i === 0}
          canEdit={i === 0 && data.canEdit} open={open.has(v.version)} onToggle={() => toggle(v.version)} />
      ))}
      <div className="pt-1 text-[11.5px] text-ink-3">
        Newest on top. <mark className="rounded-[3px] bg-lav-soft px-0.5 text-ink">Highlighted</mark> is new against the version below, <del>struck through</del> was taken out.
        {" "}{data.canEdit ? "Only the newest version can be edited; saving adds a new version." : "Versions are read-only. The owner of the assessment and the owners of functions this article concerns can edit the newest one."}
      </div>
    </div>
  );
}

const when = (at: string) => new Date(at).toLocaleString([], { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

function VersionCard({ regNodeId, v, prev, latest, canEdit, open, onToggle }: {
  regNodeId: string; v: VerdictVersion; prev?: VerdictVersion; latest: boolean; canEdit: boolean; open: boolean; onToggle: () => void;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(v.text);
  const save = useAct((t: string) => post(`${nodePath(regNodeId)}/verdict-text`, { base: v.version, text: t }));
  const parts = useMemo(() => (prev ? diffWords(prev.text, v.text) : [{ kind: "same" as const, text: v.text }]), [prev?.text, v.text]);
  const changes = parts.filter((p) => p.kind !== "same" && p.text.trim()).length;
  const unchanged = text.trim() === v.text.trim();

  return (
    <div className={cx("rounded-[10px] border", latest ? "border-ink" : "border-line")}>
      <div className="flex items-center gap-2 px-3 py-2">
        <button onClick={onToggle} aria-expanded={open} className="flex min-w-0 flex-1 items-center gap-2 text-left">
          {open ? <ChevronDown size={14} className="shrink-0 text-ink-2" /> : <ChevronRight size={14} className="shrink-0 text-ink-2" />}
          <span className="mono shrink-0 text-[11px] text-ink-2">v{v.version}</span>
          <span className="truncate text-[13px]">{v.model ? "Model proposal" : v.by}</span>
          <span className="shrink-0 text-[12px] text-ink-3">· {when(v.at)}</span>
          {prev && <span className="shrink-0 text-[11.5px] text-ink-3">· {changes ? `${changes} change${changes === 1 ? "" : "s"}` : "no change"}</span>}
        </button>
        {latest ? <Chip tone="ink">Latest</Chip> : <Chip tone="mute" title="Older versions cannot be edited">Read-only</Chip>}
        {canEdit && !editing && <Button size="sm" variant="ghost" onClick={() => { setText(v.text); setEditing(true); if (!open) onToggle(); }}><Pencil size={12} /> Edit</Button>}
      </div>
      {open && (
        <div className="border-t border-line px-3 py-2.5">
          {editing ? (
            <form onSubmit={(e) => { e.preventDefault(); if (!unchanged) save.mutate(text, { onSuccess: () => setEditing(false) }); }}>
              <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} rows={Math.min(24, Math.max(6, text.split("\n").length + 2))}
                className="w-full resize-y rounded-[6px] border border-line bg-paper p-2 text-[13.5px] leading-relaxed outline-none focus:border-ink" />
              <div className="mt-1.5 flex items-center gap-1.5">
                <Button variant="primary" size="sm" busy={save.isPending} disabled={unchanged}>Save as version {v.version + 1}</Button>
                <Button variant="ghost" size="sm" type="button" onClick={() => setEditing(false)}>Cancel</Button>
                <span className="text-[11.5px] text-ink-3">Version {v.version} stays as it is.</span>
              </div>
              <div className="mt-1.5"><ErrorNote error={save.error} /></div>
            </form>
          ) : (
            <div className="whitespace-pre-wrap text-[13.5px] leading-relaxed">
              {parts.map((p, i) => p.kind === "same" ? <span key={i}>{p.text}</span>
                : p.kind === "add" ? <mark key={i} className="rounded-[3px] bg-lav-soft text-ink shadow-[inset_0_-1px_0_var(--color-lav)]">{p.text}</mark>
                  : <del key={i} className="text-ink-3">{p.text}</del>)}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

type Part = { kind: "same" | "add" | "del"; text: string };

/**
 * Word-level difference between two texts (longest common subsequence over words, punctuation marks and the spaces
 * between them). Punctuation is a token of its own, so adding a comma after "R&D" marks the comma, not the word.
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
