import { createContext, useContext, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { get, getUser, nodePath, setUser, type ArticleTree, type Me, type Handoff, type Highlights, type Meta, type Org, type Question, type RegNode, type Regulation, type Scope, type Status, type TocNode, type VerdictTexts } from "./api";

export type Tab = "org" | "verdict" | "handoff";

type AppState = {
  regId: string; setRegId: (id: string) => void;
  nodeId: string | null; setNodeId: (id: string | null) => void;
  tab: Tab; setTab: (t: Tab) => void;
  /** whether the article text is shown; starts closed, as nothing is picked yet */
  readerOpen: boolean; setReaderOpen: (open: boolean) => void;
  /** opens an article in the Check tab; the article text stays open or closed as it is */
  openArticle: (id: string) => void;
  /** regulation whose facts the Organisation tab should scroll to; set by the pointer line in the Check tab */
  orgFocus: string | null; setOrgFocus: (id: string | null) => void;
  /** the acting person (no login in the prototype: chosen in the top bar) */
  userId: string; setUserId: (id: string) => void;
  showRegulationFacts: () => void;
};
const Ctx = createContext<AppState | null>(null);

export function AppProvider({ children }: { children: ReactNode }) {
  const [regId, setReg] = useState("eu-ai-act");
  const [nodeId, setNodeId] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("org");
  const [readerOpen, setReaderOpen] = useState(false);
  const setRegId = (id: string) => { setReg(id); setNodeId(null); };
  const [orgFocus, setOrgFocus] = useState<string | null>(null);
  const [userId, setUid] = useState(getUser());
  const qc = useQueryClient();
  // what a person may see differs, so everything is fetched again for the new person
  const setUserId = (id: string) => { setUser(id); setUid(id); void qc.invalidateQueries(); };
  const openArticle = (id: string) => { setNodeId(id); setTab("verdict"); };
  const showRegulationFacts = () => { setOrgFocus(regId); setTab("org"); };
  return <Ctx.Provider value={{ regId, setRegId, nodeId, setNodeId, tab, setTab, readerOpen, setReaderOpen, openArticle, orgFocus, setOrgFocus, showRegulationFacts, userId, setUserId }}>{children}</Ctx.Provider>;
}
export const useApp = () => useContext(Ctx)!;

export const useMe = () => { const { userId } = useApp(); return useQuery({ queryKey: ["me", userId], queryFn: () => get<Me>("/me") }); };
export const useMeta = () => useQuery({ queryKey: ["meta"], queryFn: () => get<Meta>("/meta"), staleTime: Infinity });
export const useRegulations = () => useQuery({ queryKey: ["regulations"], queryFn: () => get<Regulation[]>("/regulations") });
export const useToc = (regId: string) => useQuery({ queryKey: ["toc", regId], queryFn: () => get<TocNode[]>(`/regulations/${regId}/toc`), staleTime: Infinity });
export const useNode = (id: string | null) => useQuery({ queryKey: ["node", id], queryFn: () => get<RegNode>(nodePath(id!)), enabled: !!id, staleTime: Infinity });
export const useHighlights = (id: string | null) => useQuery({ queryKey: ["highlights", id], queryFn: () => get<Highlights>(`${nodePath(id!)}/highlights`), enabled: !!id });
export const useOrg = () => useQuery({ queryKey: ["org"], queryFn: () => get<Org>("/org") });
export const useScope = (regId: string) => useQuery({ queryKey: ["scope", regId], queryFn: () => get<Scope>(`/regulations/${regId}/scope`) });
/** Polls once a second while a run is in progress, so verdicts tick into the table of contents. */
export const useStatus = (regId: string) =>
  useQuery({ queryKey: ["status", regId], queryFn: () => get<Status>(`/regulations/${regId}/status`), refetchInterval: (q) => (q.state.data?.run?.status === "running" ? 1000 : false) });
export const useArticleTree = (id: string | null, live: boolean) =>
  useQuery({ queryKey: ["tree", id], queryFn: () => get<ArticleTree>(`${nodePath(id!)}/tree`), enabled: !!id, refetchInterval: live ? 1500 : false });
export const useVerdictTexts = (id: string | null) => useQuery({ queryKey: ["verdict-text", id], queryFn: () => get<VerdictTexts>(`${nodePath(id!)}/verdict-text`), enabled: !!id });
export const useQuestions = (regId: string, enabled = true) => useQuery({ queryKey: ["questions", regId], queryFn: () => get<Question[]>(`/regulations/${regId}/questions`), enabled });
export const useHandoff = (regId: string, enabled: boolean) => useQuery({ queryKey: ["handoff", regId], queryFn: () => get<Handoff>(`/regulations/${regId}/handoff`), enabled });

/** Every change can move counters somewhere else on the screen, and the data is small: refetch everything. */
export function useAct<TArg = void, TOut = unknown>(fn: (arg: TArg) => Promise<TOut>) {
  const qc = useQueryClient();
  return useMutation({ mutationFn: fn, onSettled: () => qc.invalidateQueries() });
}
