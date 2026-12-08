import { useEffect, useState } from "react";
import { Check, ChevronDown, ChevronRight, CircleHelp, Pause, Play, RefreshCw, RotateCcw, ScrollText, ShieldCheck } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { get, nodePath, post, type ArticleTree, type LlmCall, type Question, type Scope, type TreeNode } from "../api";
import { useAct, useApp, useArticleTree, useMe, useOrg, useQuestions, useRegulations, useScope, useStatus } from "../hooks";
import { Button, Chip, cx, Empty, ErrorNote, Menu, Modal, Spinner, StateMark } from "./ui";

/** Tab 2: the layered check. Company first, then business units, functions and processes, as a tree a person can correct. */
export function CheckTab() {
  const app = useApp();
  const org = useOrg().data;
  const scope = useScope(app.regId).data;
  const hasScope = !!scope && !scope.none;

  const me = useMe().data;
  if (!org || !scope || !me) return <div className="p-6"><Spinner /></div>;
  // a function owner reads results and decides on their own rows; running the check is for the lead
  if (!me.lead) {
    return (
      <div className="p-4">
        <OpenQuestions enabled={hasScope} />
        {hasScope ? <ArticleView /> : <Empty title="Not checked yet">The owner of the assessment has not started the check for this regulation.</Empty>}
      </div>
    );
  }
  // there is no lock on the organisation; these two things are all a check needs from it
  const missing = org.pending > 0 ? `${org.pending} proposals from documents still wait for review.` : !org.units.some((u) => u.kind === "unit" && u.inScope) ? "No business unit is in scope yet." : null;
  if (!hasScope && missing) {
    return (
      <div className="p-6">
        <Empty title="The organisation is not ready for a check">
          {missing} The check reads the company's structure, functions, processes and facts as they stand.
          <div className="mt-3"><Button variant="primary" onClick={() => app.setTab("org")}>Go to Organisation</Button></div>
        </Empty>
      </div>
    );
  }
  return (
    <div className="p-4">
      <RegulationFactsPointer scope={hasScope ? scope : null} />
      <OpenQuestions enabled={hasScope} />
      {hasScope && (
        <>
          <div className="mb-3 mt-2 flex min-h-8 items-center gap-2">
            <RegulationFactsLink scope={scope} />
            <span className="flex-1" />
            <RunStatus />
          </div>
          <ArticleView />
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------ once per regulation: how the company falls under it

/**
 * What the company is under the regulation is a handful of facts, kept and corrected in the Organisation tab.
 * Here they appear in full exactly once, before the first run, because that run rests on them and starting it
 * is the sign-off. After that one line points to them.
 */
function RegulationFactsPointer({ scope }: { scope: Scope | null }) {
  const app = useApp();
  const reg = useRegulations().data?.find((r) => r.id === app.regId);
  const company = useOrg().data?.units.find((u) => u.kind === "company")?.name ?? "the company";
  const status = useStatus(app.regId).data;
  const derive = useAct(() => post(`/regulations/${app.regId}/scope/run`));
  const name = reg?.shortTitle ?? "regulation";

  if (!scope) {
    return (
      <div className="rounded-[10px] border border-line bg-panel p-4">
        <div className="eyebrow">Before the articles · once per regulation</div>
        <div className="mt-1 text-[15px]">How does {company} fall under the {name}?</div>
        <p className="mt-1 text-[12.5px] text-ink-2">The model reads the scope and definition articles and writes the answer as company facts: whether the company is in scope, and which of the regulation's categories it falls into, for example a role such as provider. They are kept with the other company facts in the Organisation tab.</p>
        <div className="mt-3"><Button variant="primary" busy={derive.isPending} onClick={() => derive.mutate()}><Play size={13} /> Read scope and definitions</Button></div>
        <div className="mt-2"><ErrorNote error={derive.error} /></div>
      </div>
    );
  }
  const n = scope.facts.length;
  if (status && !status.run) {
    return (
      <div className="rounded-[10px] border border-line p-4">
        <div className="eyebrow">Before the articles · read once</div>
        <div className="mt-1 text-[15px]">{company} under the {name}</div>
        <div className="mt-2">
          {scope.facts.map((f) => (
            <div key={f.id} className="flex items-start gap-2 border-b border-line/60 py-1.5 text-[13px] last:border-0">
              <span className="mono mt-px shrink-0 rounded-[4px] border border-line px-1 text-[10.5px] text-ink-2">{f.id}</span>
              <span className="min-w-0 flex-1">{f.statement}</span>
            </div>
          ))}
          {!n && <div className="text-[12.5px] text-ink-3">The company facts do not yet say how {company} falls under this regulation.</div>}
        </div>
        <p className="mt-2 text-[12px] text-ink-2">
          Every article check reads these sentences, and starting the check signs them off. Wrong or incomplete?{" "}
          <button className="underline hover:text-ink" onClick={app.showRegulationFacts}>Correct them in Organisation ›</button>
        </p>
      </div>
    );
  }
  return null;
}

/** After the first run: one line in the status row that leads to the facts in the Organisation tab. */
function RegulationFactsLink({ scope }: { scope: Scope }) {
  const app = useApp();
  const reg = useRegulations().data?.find((r) => r.id === app.regId);
  const company = useOrg().data?.units.find((u) => u.kind === "company")?.name ?? "the company";
  const status = useStatus(app.regId).data;
  if (!status?.run) return null;
  const n = scope.facts.length;
  return (
    <button onClick={app.showRegulationFacts} title="Shown and corrected with the other company facts in the Organisation tab" className="flex min-w-0 items-center gap-1 text-[12.5px] text-ink-2 hover:text-ink">
      <span className="truncate">Rests on {n} fact{n === 1 ? "" : "s"} about {company} under the {reg?.shortTitle ?? "regulation"}</span> <ChevronRight size={13} className="shrink-0" />
    </button>
  );
}

// ------------------------------------------------------------ open questions, where the next action is

/**
 * Unanswered questions sit above the run status: after the regulation facts are read, they are the next
 * thing to settle before starting the articles. Answers become company facts and are visible in Organisation.
 */
function OpenQuestions({ enabled }: { enabled: boolean }) {
  const app = useApp();
  const questions = useQuestions(app.regId, enabled).data ?? [];
  const open = questions.filter((q) => !q.answer);
  const [expanded, setExpanded] = useState(true);
  // a question in the tree asks the panel to show itself before the reader is sent to it
  useEffect(() => {
    const show = () => setExpanded(true);
    window.addEventListener("hlia:show-open-questions", show);
    return () => window.removeEventListener("hlia:show-open-questions", show);
  }, []);
  if (!enabled || !open.length) return null;
  return (
    <div id="open-questions" className="mt-3 rounded-[10px] border border-lav bg-lav-soft/40 p-4">
      <div className="flex flex-wrap items-baseline gap-x-2">
        <button type="button" onClick={() => setExpanded((v) => !v)} aria-expanded={expanded} title={expanded ? "Fold the questions" : "Show the questions"} className="flex items-center gap-1 text-left">
          {expanded ? <ChevronDown size={14} className="text-ink-2" /> : <ChevronRight size={14} className="text-ink-2" />}
          <span className="eyebrow">Open questions · {open.length}</span>
        </button>
        <span className="text-[12px] text-ink-2">An answer becomes a company fact; affected articles are marked for a re-check.</span>
      </div>
      {expanded && <div className="mt-2 space-y-2">{open.map((q) => <QuestionCard key={q.id} q={q} />)}</div>}
    </div>
  );
}

/** A question in an article's tree sends the reader to the panel, opening it first if it was folded. */
function showOpenQuestions() {
  window.dispatchEvent(new Event("hlia:show-open-questions"));
  document.getElementById("open-questions")?.scrollIntoView({ behavior: "smooth", block: "start" });
}

function QuestionCard({ q }: { q: Question }) {
  const app = useApp();
  const [text, setText] = useState("");
  const answer = useAct((statement: string) => post(`/regulations/${app.regId}/questions/answer`, { question: q.question, answer: statement, unitId: q.unitId }));
  // One-click shortcut, offered on every question. Only the word is stored: the fact keeps its question in its source, and factText() joins the two where a reader sees them.
  const quick = (word: "Yes" | "No") => answer.mutate(word, { onSuccess: () => setText("") });
  return (
    <div className="rounded-[10px] border border-lav bg-paper/70 p-3">
      <div className="flex items-start gap-2">
        <CircleHelp size={15} className="mt-0.5 shrink-0" />
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px]">{q.question}</div>
          <div className="mt-1 flex flex-wrap items-center gap-1 text-[12px] text-ink-2">
            <span>Concerns {q.unitName}</span>
            {q.askFunction && <span>· ask {q.askFunction}</span>}
            {q.articles.length > 0 && <span>· raised by</span>}
            {q.articles.slice(0, 8).map((a) => <Chip key={a.id} onClick={() => app.openArticle(a.id)}>{a.label.replace("Article ", "Art. ")}</Chip>)}
            {q.articles.length > 8 && <span>and {q.articles.length - 8} more</span>}
          </div>
          <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) answer.mutate(text, { onSuccess: () => setText("") }); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Answer as a statement about the company" className="h-8 flex-1 rounded-[6px] border border-line bg-paper px-2 text-[13px] outline-none focus:border-ink" />
            <Button size="md" type="button" disabled={answer.isPending} onClick={() => quick("Yes")}>Yes</Button>
            <Button size="md" type="button" disabled={answer.isPending} onClick={() => quick("No")}>No</Button>
            <Button variant="primary" busy={answer.isPending} disabled={!text.trim()}>Save</Button>
          </form>
          <ErrorNote error={answer.error} />
        </div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------ run over all articles: one status line

/** In the Check tab, where an answer makes a re-check due; there without the menu. */
export function RunStatus({ menu = true }: { menu?: boolean }) {
  const app = useApp();
  const status = useStatus(app.regId).data;
  const run = status?.run;
  const c = status?.counts;
  const scope = useScope(app.regId).data;
  // company facts changed since the regulation facts were derived: the re-check derives them again first
  const outdated = !!scope && !scope.none && scope.outdated;
  const start = useAct((mode: "all" | "stale") => post(`/regulations/${app.regId}/runs`, { mode }));
  const ctl = useAct((action: "pause" | "resume" | "stop") => post(`/runs/${run!.id}/${action}`));
  const bulk = useAct(() => post<{ verified: number }>(`/regulations/${app.regId}/verify-clear`));
  const error = start.error ?? ctl.error ?? bulk.error;
  if (!c) return null;

  const active = run && (run.status === "running" || run.status === "paused");
  // an article can be stale and unchecked at once (an answer waiting for a re-check): count it once
  const pending = Object.values(status?.articles ?? {}).filter((a) => a.stale || a.letter === "-").length;
  if (active) {
    const pct = run.total ? Math.round((100 * run.done) / run.total) : 0;
    return (
      <>
        <span className="h-1.5 w-28 overflow-hidden rounded-full bg-panel-2"><span className="block h-full bg-ink transition-all" style={{ width: `${pct}%` }} /></span>
        <span className="mono text-[11px] text-ink-2">{run.done}/{run.total}</span>
        {run.status === "running"
          ? <Button size="sm" onClick={() => ctl.mutate("pause")}><Pause size={12} /> Pause</Button>
          : <><Button size="sm" variant="primary" onClick={() => ctl.mutate("resume")}><Play size={12} /> Resume</Button><Button size="sm" variant="ghost" onClick={() => ctl.mutate("stop")}>Stop</Button></>}
      </>
    );
  }
  const checked = c.total - c.none;
  return (
    <>
      {error ? <span className="max-w-64 truncate text-[12px] text-warn" title={String((error as Error).message ?? error)}>{String((error as Error).message ?? error)}</span>
        : run?.status === "failed" ? <span className="max-w-64 truncate text-[12px] text-warn" title={run.error ?? ""}>Run failed: {run.error}</span> : null}
      {!checked && <Button variant="primary" size="sm" busy={start.isPending} onClick={() => start.mutate("all")}><Play size={12} /> Check all {c.total} articles</Button>}
      {checked > 0 && (pending > 0 || outdated) && (
        <Button variant="primary" size="sm" busy={start.isPending} onClick={() => start.mutate("stale")} title={c.stale || outdated ? "Facts changed after these articles were checked" : "Articles that have not been checked yet"}>
          <RefreshCw size={12} /> {c.stale || outdated ? `Re-check${pending ? ` ${pending}` : ""} · facts changed` : `Check ${pending} unchecked`}
        </Button>
      )}
      {checked > 0 && menu && (
        <Menu title="More actions for the whole regulation" items={[
          { label: "Check all articles again", hint: "Runs the model over every article. Decisions a person made stay.", onClick: () => start.mutate("all") },
          { label: "Verify the clear “not applicable”", hint: "Marks as verified every article the model greyed at company level with high confidence. The rest deserve a look each.", onClick: () => bulk.mutate() },
        ]} />
      )}
    </>
  );
}

// ------------------------------------------------------------ the tree for one article

const WORD: Record<string, string> = { applies: "applies", not: "does not apply", needs_info: "needs information", unchecked: "not checked" };
/** The answer for the article as a whole, in words: it is the first thing a person wants to read. */
const HEADLINE: Record<string, (c: string) => string> = {
  applies: (c) => `Applies to ${c}`, not: (c) => `Does not apply to ${c}`,
  needs_info: (c) => `Open for ${c}: information is missing`, unchecked: (c) => `Not checked for ${c}`,
};
/** Everything a re-check can change, as one string: used to say whether it changed anything. */
const signature = (n: TreeNode): string => `${n.key}=${n.ai?.state ?? ""}|${n.ai?.reason ?? ""}|${n.effective};` + n.children.map(signature).join("");
const rowsOf = (n: TreeNode): TreeNode[] => [n, ...n.children.flatMap(rowsOf)];

function ArticleView() {
  const app = useApp();
  const status = useStatus(app.regId).data;
  const live = status?.run?.status === "running";
  const q = useArticleTree(app.nodeId, !!live);
  const [trace, setTrace] = useState(false);
  // A re-check that confirms the verdict changes nothing on screen, so it has to say that it ran.
  const [note, setNote] = useState<{ id: string; text: string } | null>(null);
  const recheck = useAct(async () => {
    const id = app.nodeId!;
    const before = q.data?.checked ? q.data.tree : null;
    const after = await post<ArticleTree>(`${nodePath(id)}/check`, {});
    const time = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    if (!before) return setNote({ id, text: `Checked at ${time}.` });
    const was = new Map(rowsOf(before).map((r) => [r.key, signature({ ...r, children: [] })]));
    const changed = rowsOf(after.tree).filter((r) => was.get(r.key) !== signature({ ...r, children: [] })).length;
    setNote({ id, text: changed
      ? `Checked again at ${time}: the model's verdict or reason changed in ${changed} row${changed === 1 ? "" : "s"}.`
      : `Checked again at ${time}: the model gave the same verdict and reasons. Nothing it rests on has changed since the last check.` });
  });
  const verify = useAct((verified: boolean) => post(`${nodePath(app.nodeId!)}/verify`, { verified }));
  const lead = !!useMe().data?.lead;

  if (!app.nodeId) return <Empty title="Select an article">Pick an article or annex in the table of contents to see its check.</Empty>;
  if (!q.data) return <Spinner />;
  const a = q.data;
  return (
    <div>
      <div className="flex items-start gap-1.5 pb-2">
        <div className="min-w-0 flex-1">
          <div className="text-[16px] leading-tight">{a.label}</div>
          <div className="truncate text-[13px] text-ink-2">{a.title}</div>
        </div>
        {a.checked && <button onClick={() => setTrace(true)} title="What the model was asked and what it answered for this article" className="flex h-7 w-7 items-center justify-center rounded-[6px] text-ink-2 hover:bg-panel-2 hover:text-ink"><ScrollText size={14} /></button>}
        {a.checked && lead && (
          <Button size="sm" variant="ghost" className={cx(a.stale && "text-warn")} busy={recheck.isPending} onClick={() => recheck.mutate()} title={a.stale ? "A fact this check rests on has changed since it ran" : "Run the model again for this article"}>
            <RefreshCw size={12} /> {a.stale ? "Re-check · facts changed" : "Re-check"}
          </Button>
        )}
        {a.checked && lead && (a.verified
          ? <Button size="sm" onClick={() => verify.mutate(false)} title="Click to withdraw the verification"><ShieldCheck size={13} /> Verified by {a.verified.by}</Button>
          : <Button size="sm" variant="primary" busy={verify.isPending} onClick={() => verify.mutate(true)}><Check size={13} /> Verify</Button>)}
        {a.checked && !lead && a.verified && <span className="flex h-7 items-center gap-1 text-[12px] text-ink-2"><ShieldCheck size={13} /> Verified by {a.verified.by}</span>}
      </div>
      <ErrorNote error={recheck.error ?? verify.error} />
      {note?.id === a.regNodeId && <div className="mb-2 rounded-[6px] bg-panel px-2.5 py-1.5 text-[12px] text-ink-2">{note.text}</div>}
      {!a.checked ? (
        <Empty title="Not checked yet">
          {lead ? "Check all articles with the button above, or only this one." : "The owner of the assessment has not checked this article yet."}
          {lead && <div className="mt-3"><Button busy={recheck.isPending} onClick={() => recheck.mutate()}><Play size={13} /> Check this article</Button></div>}
        </Empty>
      ) : (
        <div className="rounded-[10px] border border-line py-1"><NodeRow node={a.tree} depth={0} regNodeId={a.regNodeId} /></div>
      )}
      {a.checked && <div className="mt-2 text-[11.5px] text-ink-3">The first row is the answer for the article and why. Below it: filled dot, applies; hollow and grey, does not. Click a row for its reasoning and facts; hover it to exclude it or bring it back{lead ? "" : " (rows of your own function only)"}. Deciding against the model asks for a short reason.</div>}
      {trace && <TraceModal regNodeId={a.regNodeId} label={a.label} onClose={() => setTrace(false)} />}
    </div>
  );
}

/** Where an article that applies lands, in one line under the answer. */
function reach(company: TreeNode) {
  const on = (n: TreeNode) => n.effective === "applies" && !n.blocked;
  const units = company.children.filter((c) => c.layer === "unit");
  const hit = units.filter(on);
  const fns = hit.flatMap((u) => u.children.filter((f) => f.layer === "function" && on(f)));
  const procs = new Set(fns.flatMap((f) => f.children.filter((p) => p.layer === "process" && on(p)).map((p) => p.label)));
  const n = (k: number, one: string, many: string) => `${k} ${k === 1 ? one : many}`;
  if (!hit.length) return "No business unit in scope is concerned.";
  return `Concerns ${hit.length} of the ${n(units.length, "unit", "units")} assessed: ${n(fns.length, "function has", "functions have")} to act, ${n(procs.size, "process is", "processes are")} affected.`;
}

/**
 * One row: dot, name, one line of reason. Everything else (cited facts, confidence, what the model said before
 * a person changed it) opens on click. Only rows a person changed carry a mark.
 */
/** What a verdict of each layer was decided from, so that a row without cited facts does not look unfounded. */
const BASIS: Record<string, string> = {
  function: "Decided from the article and the processes this function owns. No company fact enters this step, so the answer is the same for every unit with these functions.",
  process: "Chosen together with its function, from the article and the description of the process.",
};

function NodeRow({ node, depth, regNodeId, parent }: { node: TreeNode; depth: number; regNodeId: string; parent?: string }) {
  const live = node.effective === "applies" && !node.blocked;
  const [open, setOpen] = useState(node.layer === "company" || live);
  const top = node.layer === "company";
  const [detail, setDetail] = useState(top);
  const [showRest, setShowRest] = useState(false);
  const set = useAct((v: { state: "applies" | "not" | null; comment?: string }) => post(`${nodePath(regNodeId)}/verdicts`, { key: node.key, ...v }));
  // a decision against the model (or where the model said nothing) needs a reason; one that agrees with it does not
  const [asking, setAsking] = useState<"applies" | "not" | null>(null);
  const [why, setWhy] = useState("");
  const decide = (state: "applies" | "not") => {
    if ((node.ai?.state ?? "unchecked") === state) return set.mutate({ state });
    setWhy(""); setAsking(state);
  };
  const branch = useAct(() => post(`${nodePath(regNodeId)}/check`, { key: node.key }));

  const greyed = node.blocked || node.effective === "not" || node.effective === "unchecked";
  const kids = node.children;
  // under a function that has to act, unaffected processes are folded away; they are the long tail
  const fold = node.layer === "function" && live;
  const shown = fold && !showRest ? kids.filter((k) => k.effective !== "not") : kids;
  const hidden = kids.length - shown.length;
  const overridden = !!node.human && (!node.ai || node.ai.state === "unchecked" || node.human.state !== node.ai.state);
  const questions = (node.extra?.openQuestions ?? []) as Array<{ question: string; askFunction: string | null }>;
  const sops = (node.extra?.sops ?? []) as Array<{ id: string; title: string }>;
  // the model lists the processes an article affects; for the others there is no sentence of its own
  const silent = node.layer === "process" && node.ai?.state === "not" && !node.ai.reason ? "Not among the processes the model named for this article." : "";
  const reason = node.blocked ? "" : overridden ? `${node.human!.by} ${node.human!.state === "applies" ? "included this" : "excluded this"}${node.human!.comment ? `: ${node.human!.comment}` : ". No reason was recorded."}` : node.answered ? "The open question is answered. Check this article again to see what the answer changes." : node.ai?.reason || silent;
  // every row can say where its verdict comes from, also one that was never put to the model
  const hasDetail = !!(node.ai || node.human || node.blocked);

  return (
    <div>
      <div className={cx("group relative flex items-start gap-1.5 py-1 pr-2 hover:bg-panel", node.stale && !node.blocked && "bg-warn-soft/40")} style={{ paddingLeft: 8 + depth * 18 }}>
        {kids.length ? (
          <button className="mt-0.5 shrink-0 text-ink-2" onClick={() => setOpen((o) => !o)}>{open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}</button>
        ) : <span className="w-[14px] shrink-0" />}
        <span className="mt-[3px] shrink-0"><StateMark state={node.effective} blocked={node.blocked} /></span>
        <div className="min-w-0 flex-1">
          <div className={cx(hasDetail && "cursor-pointer")} onClick={() => hasDetail && setDetail((d) => !d)} title={hasDetail && !detail ? "Click for the reasoning and its facts" : undefined}>
            <div className="flex items-center gap-x-2">
              <span className={cx("truncate", top ? "text-[14.5px] font-medium" : "text-[13px]", greyed && !top && "text-ink-3")}>{top ? (node.answered ? `Answered for ${node.label}: waiting for a re-check` : (HEADLINE[node.effective] ?? HEADLINE.unchecked)(node.label)) : node.label}</span>
              {node.sublabel && node.layer !== "company" && <span className="shrink-0 text-[11.5px] text-ink-3">{node.sublabel}</span>}
              {node.layer === "function" && node.extra?.lead && live && <span className="shrink-0 text-[11.5px] text-ink-2">· leads</span>}
              {node.layer === "process" && live && sops.length > 0 && <span className="shrink-0 text-[11.5px] text-ink-2" title={sops.map((s) => `${s.id} ${s.title}`).join("\n")}>→ {sops.length} SOP{sops.length > 1 ? "s" : ""}</span>}
              <span className="flex-1" />
              {overridden && !node.blocked && <Chip tone="lav" title={`Decided by ${node.human!.by}, against the model`}>{node.human!.by}</Chip>}
            </div>
            {reason && <div className={cx(top ? "mt-0.5 text-[13px] text-ink" : "text-[12px]", !detail && !top && "truncate", !top && (greyed ? "text-ink-3" : "text-ink-2"))}>{reason}</div>}
            {top && live && <div className="mt-0.5 text-[12px] text-ink-2">{reach(node)}</div>}
          </div>
          {detail && node.blocked && (
            <div className="mb-1 mt-1 border-l border-line pl-2 text-[12px] text-ink-3">
              Not put to the model: {parent ?? "the row above"} does not apply, so nothing below it was checked. Bring {parent ?? "it"} back to have this checked.
            </div>
          )}
          {detail && hasDetail && !node.blocked && (
            <div className="mb-1 mt-1 space-y-1 border-l border-line pl-2 text-[12px] text-ink-2">
              {overridden && node.ai && node.ai.state !== "unchecked" && <div>The model said: {WORD[node.ai.state]}{node.ai.reason ? `. ${node.ai.reason}` : "."}</div>}
              {node.layer === "company" && (node.extra?.addressee || node.extra?.nature) && (
                <div>
                  {/* the reason usually names the addressee already; do not say it twice */}
                  {node.extra.addressee && reason.toLowerCase().includes(String(node.extra.addressee).toLowerCase()) ? "" : node.extra.addressee ? `Addressed to ${node.extra.addressee} · ` : "No addressee · "}
                  {node.extra.nature ? `Kind of article: ${String(node.extra.nature).replace(/_/g, " ")}` : ""}
                </div>
              )}
              {node.facts.map((f) => <div key={f.id} className="flex items-start gap-1.5"><span className="mono mt-px shrink-0 rounded-[4px] border border-line px-1 text-[10.5px]">{f.id}</span><span>{f.statement}</span></div>)}
              {node.ai && node.ai.state !== "unchecked" && node.ai.by !== "rule" && BASIS[node.layer] && <div>{BASIS[node.layer]}</div>}
              <div className="text-ink-3">
                {node.ai && node.ai.state !== "unchecked"
                  ? node.ai.by === "rule" ? "Follows from the company-level verdict; no model call."
                    : `Model verdict${node.answered ? " before the answer" : ""}: ${WORD[node.ai.state]}${node.ai.confidence ? ` · confidence ${node.ai.confidence}` : ""}${node.facts.length || BASIS[node.layer] ? "" : " · no fact cited"}`
                  : "Not checked by the model."}
                {node.human && !overridden && ` Confirmed by ${node.human.by}.`}
              </div>
            </div>
          )}
          {!node.blocked && node.effective !== "not" && questions.map((q) => (
            <button key={q.question} onClick={showOpenQuestions} className="mt-1 flex items-start gap-1.5 rounded-[6px] border border-lav bg-lav-soft px-2 py-1 text-left text-[12px] hover:border-ink">
              <CircleHelp size={13} className="mt-px shrink-0" /><span>{q.question}{q.askFunction && <span className="text-ink-2"> Ask: {q.askFunction}</span>}</span>
            </button>
          ))}
          {asking && (
            <form className="mb-1 mt-1 rounded-[6px] border border-ink bg-paper p-2" onSubmit={(e) => { e.preventDefault(); if (why.trim().length >= 3) set.mutate({ state: asking, comment: why }, { onSuccess: () => setAsking(null) }); }}>
              <div className="text-[12px] text-ink-2">
                {node.ai && node.ai.state !== "unchecked" ? `The model said: ${WORD[node.ai.state]}. ` : "The model has not judged this row. "}
                Why does this {asking === "applies" ? "apply" : "not apply"}? The reason is kept with the decision and goes into the export.
              </div>
              <div className="mt-1.5 flex gap-1.5">
                <input autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Short reason" className="h-7 min-w-0 flex-1 rounded-[6px] border border-line px-2 text-[12.5px] outline-none focus:border-ink" />
                <Button size="sm" variant="primary" busy={set.isPending} disabled={why.trim().length < 3}>{asking === "applies" ? "Include" : "Exclude"}</Button>
                <Button size="sm" variant="ghost" type="button" onClick={() => setAsking(null)}>Cancel</Button>
              </div>
            </form>
          )}
          {node.canCheckBranch && node.canEdit && (
            <div className="mt-1"><Button size="sm" variant="primary" busy={branch.isPending} onClick={() => branch.mutate()}><Play size={12} /> Check this branch</Button><span className="ml-2 text-[11.5px] text-ink-3">Runs the model for the rows below this one.</span></div>
          )}
          <ErrorNote error={set.error ?? branch.error} />
        </div>
        {!node.blocked && node.canEdit && !asking && (
          <div className="invisible absolute right-2 top-0.5 flex items-center gap-1 rounded-[6px] border border-line bg-paper p-0.5 group-hover:visible">
            {node.effective === "applies" || node.effective === "needs_info"
              ? <Button size="sm" variant="ghost" busy={set.isPending} onClick={() => decide("not")}>Exclude</Button>
              : <Button size="sm" variant="ghost" busy={set.isPending} onClick={() => decide("applies")}>Include</Button>}
            {node.effective === "needs_info" && <Button size="sm" variant="ghost" onClick={() => decide("applies")}>Include</Button>}
            {node.human && <Button size="sm" variant="ghost" onClick={() => set.mutate({ state: null })}><RotateCcw size={12} /> Revert</Button>}
          </div>
        )}
      </div>
      {open && shown.map((k) => <NodeRow key={k.key + k.effective + k.blocked} node={k} depth={depth + 1} regNodeId={regNodeId} parent={node.blocked ? parent : node.label} />)}
      {open && fold && (hidden > 0 || showRest) && kids.some((k) => k.effective === "not") && (
        <button className="py-0.5 text-[11.5px] text-ink-3 underline hover:text-ink" style={{ paddingLeft: 8 + (depth + 1) * 18 + 20 }} onClick={() => setShowRest((s) => !s)}>
          {showRest ? "Hide unaffected processes" : `${hidden} more process${hidden === 1 ? "" : "es"}, not affected`}
        </button>
      )}
    </div>
  );
}

function TraceModal({ regNodeId, label, onClose }: { regNodeId: string; label: string; onClose: () => void }) {
  const calls = useQuery({ queryKey: ["trace", regNodeId], queryFn: () => get<LlmCall[]>(`${nodePath(regNodeId)}/trace`) }).data;
  const [sel, setSel] = useState(0);
  const c = calls?.[sel];
  return (
    <Modal wide title={`Model calls for ${label}`} onClose={onClose}>
      {!calls ? <Spinner /> : !calls.length ? <div className="text-ink-2">No model call recorded.</div> : (
        <div className="grid grid-cols-[220px_minmax(0,1fr)] gap-4">
          <div>
            {calls.map((x, i) => (
              <button key={x.id} onClick={() => setSel(i)} className={cx("mb-1 block w-full rounded-[6px] border px-2 py-1.5 text-left", i === sel ? "border-ink" : "border-line hover:border-ink")}>
                <div className="mono text-[11px]">{x.task}</div>
                <div className="text-[11.5px] text-ink-2">{x.promptVersion} · {x.ms} ms · {x.ok ? "valid" : "rejected"}</div>
              </button>
            ))}
          </div>
          {c && (
            <div className="min-w-0">
              <div className="eyebrow pb-1">System prompt · {c.provider} · {c.model}</div>
              <pre className="mono scroll max-h-44 whitespace-pre-wrap rounded-[6px] bg-panel p-2 text-[11px]">{c.system}</pre>
              <div className="eyebrow pb-1 pt-3">User prompt</div>
              <pre className="mono scroll max-h-56 whitespace-pre-wrap rounded-[6px] bg-panel p-2 text-[11px]">{c.prompt}</pre>
              <div className="eyebrow pb-1 pt-3">Answer (validated against the step's schema)</div>
              <pre className="mono scroll max-h-56 whitespace-pre-wrap rounded-[6px] bg-panel p-2 text-[11px]">{JSON.stringify(c.output, null, 2)}</pre>
            </div>
          )}
        </div>
      )}
    </Modal>
  );
}
