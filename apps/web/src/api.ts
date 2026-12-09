// Thin client for the API. Types describe what the UI reads; the API is the source of truth.

export type NodeState = "applies" | "not" | "needs_info" | "unchecked";
export type Letter = "A" | "NA" | "?" | "-";

export type Regulation = {
  id: string; title: string; shortTitle: string; celex: string; sourceUrl: string; articles: number; annexes: number;
  scoped: boolean; run: { status: string; done: number; total: number } | null;
};
export type TocNode = { id: string; parentId: string | null; kind: "chapter" | "section" | "article" | "annex"; number: string; label: string; title: string; order: number };
export type RegNode = TocNode & { text: string; regulationId: string };
/** Passages of an article the latest model check rested on. */
export type Highlights = { quotes: string[]; provider: string | null; model: string | null; at: string | null };

export type Source = { type: string; ref?: string; quote?: string; asOf?: string; confidence?: string; question?: string; by?: string };
export type OrgUnit = { id: string; parentId: string | null; kind: string; name: string; note: string; inScope: boolean; status: string; source: Source; order: number };
export type OrgFunction = { id: string; unitId: string; key: string; name: string; ownerName: string; status: string; source: Source };
export type Process = { id: string; name: string; group: string; description: string; ownerFunctionKey: string; status: string; source: Source & { ownerFunction?: string } };
export type Sop = { id: string; title: string; processId: string; status: string; source: Source };
export type Fact = { id: string; unitId: string | null; statement: string; status: string; source: Source };
export type Org = {
  units: OrgUnit[]; functions: OrgFunction[]; processes: Process[]; sops: Sop[]; facts: Fact[];
  documents: Array<{ id: string; name: string; uploadedBy: string }>;
  pending: number;
};

export type FactRef = { id: string; statement: string };
/** The acting person. A lead sees and does everything; an owner sees what concerns their functions or, for a unit owner, every function of one business unit. */
export type Me = { id: string; name: string; title: string; lead: boolean; unitName: string | null; functions: Array<{ id: string; name: string; unitId: string; unitName: string }> };
/** How the company falls under one regulation: facts tagged with that regulation. */
export type RegulationFact = { id: string; statement: string; articleRef: string; by: string | null; basedOn: FactRef[] };
export type Scope = { none?: true; regulationId: string; provider: string; model: string; createdBy: string; createdAt: string; outdated: boolean; facts: RegulationFact[] };

export type Run = { id: string; status: "running" | "paused" | "done" | "failed"; mode: string; total: number; done: number; provider: string; model: string; error: string | null };
export type ArticleStatus = {
  letter: Letter; verified: boolean; stale: boolean; question: boolean; changed: boolean; confidence: string | null;
  /** a person wrote the latest verdict text: runs over the whole regulation skip the article */
  edited: boolean;
};
export type Status = {
  articles: Record<string, ArticleStatus>;
  counts: { A: number; NA: number; Q: number; none: number; verified: number; stale: number; total: number } | null;
  run: Run | null;
};

export type TreeNode = {
  key: string; layer: "company" | "unit" | "function" | "process"; label: string; sublabel: string;
  ai: { state: NodeState; by: string; reason: string; confidence: string | null } | null;
  human: { state: NodeState; by: string; at: string; comment: string } | null;
  effective: NodeState; blocked: boolean; facts: FactRef[]; extra: any; stale: boolean; canCheckBranch: boolean;
  /** the model asked for information, every question has been answered since, and the verdict waits for a re-check */
  answered: boolean;
  /** the person looking may decide on this row */
  canEdit: boolean;
  children: TreeNode[];
};
export type ArticleTree = { regNodeId: string; label: string; title: string; checked: boolean; stale: boolean; verified: { by: string; at: string } | null; canVerify: boolean; tree: TreeNode };

/**
 * The final verdict of an article (rationale, functional areas, processes), newest version first. Only the newest
 * can be edited, and an edit adds a version. After a person's edit, the model's next version waits as a proposal
 * until it is confirmed or dismissed; that is the only confirmation there is.
 */
export type VerdictFields = { rationale: string; functions: string[]; processes: string[] };
export type VerdictVersion = VerdictFields & {
  version: number; letter: Letter; by: string; model: boolean; confidence: string | null; at: string;
  /** who confirmed it, for a model version that came in as a proposal after a person's edit */
  confirmedBy: string | null; confirmedAt: string | null;
};
export type VerdictProposal = VerdictFields & { letter: Letter; confidence: string | null; at: string };
export type VerdictTexts = {
  regNodeId: string; label: string; title: string; checked: boolean; letter: Letter; verified: { by: string; at: string } | null;
  editedBy: string | null; canEdit: boolean; versions: VerdictVersion[]; proposal: VerdictProposal | null;
  /** the model wrote the latest version or proposes one: the Details view (the check tree) is offered */
  detailsAvailable: boolean;
  /** what the dropdowns offer: the functions of the units assessed and the process catalogue */
  options: { functions: string[]; processes: string[] };
};

export type Question = { id: string; question: string; topic: string | null; askFunction: string | null; unitId: string | null; unitName: string; articles: Array<{ id: string; label: string }>; answer: { factId: string; statement: string } | null };

export type Handoff = {
  regulation: { id: string; title: string; shortTitle: string }; company: string; scopeName: string;
  counts: { applies: number; not: number; needsInfo: number; unchecked: number; verified: number; total: number };
  functions: Array<{
    functionId: string; unitId: string; unitName: string; name: string; ownerName: string; leadCount: number; questions: string[];
    items: Array<{ id: string; label: string; title: string; lead: boolean; reason: string; nature: string; verified: boolean; processes: Array<{ id: string; name: string; reason: string }> }>;
  }>;
  processes: Array<{
    id: string; name: string; group: string; description: string; sops: Array<{ id: string; title: string }>; units: string[]; functions: string[];
    articles: Array<{ id: string; label: string; title: string; reason: string; nature: string; units: string[] }>;
  }>;
  sopCount: number; openQuestions: number;
};
export type Meta = {
  provider: string; model: string; personas: Array<{ id: string; name: string; role: "lead" | "owner" | "unit"; title: string; unit?: string }>;
  prompts: Array<{ task: string; version: string; system: string; model: string }>;
};
export type LlmCall = { id: string; task: string; provider: string; model: string; promptVersion: string; regNodeId: string | null; system?: string; prompt?: string; output?: unknown; ok: boolean; ms: number; createdAt: string };

let user = localStorage.getItem("hlia-user") ?? "david";
export const getUser = () => user;
export const setUser = (id: string) => { user = id; localStorage.setItem("hlia-user", id); };

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method,
    headers: { "content-type": "application/json", "x-user": user },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error((data as any)?.error ?? `${res.status} ${res.statusText}`);
  return data as T;
}
export const get = <T,>(path: string) => call<T>("GET", path);
export const post = <T = unknown,>(path: string, body: unknown = {}) => call<T>("POST", path, body);
export const patch = <T = unknown,>(path: string, body: unknown = {}) => call<T>("PATCH", path, body);
export const del = <T = unknown,>(path: string) => call<T>("DELETE", path);
export const nodePath = (id: string) => `/nodes/${encodeURIComponent(id)}`;
