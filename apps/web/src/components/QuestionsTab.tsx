import { useState } from "react";
import { CircleHelp } from "lucide-react";
import { post } from "../api";
import { useAct, useApp, useMe, useQuestions, useRegulations, useScope, useStatus } from "../hooks";
import { RunStatus } from "./CheckTab";
import { Button, Chip, Empty, ErrorNote, Spinner } from "./ui";


/** Tab 3: what the model could not decide from the facts. An answer becomes a company fact and makes a re-check due. */
export function QuestionsTab() {
  const app = useApp();
  const scoped = !!useRegulations().data?.find((r) => r.id === app.regId)?.scoped;
  const questions = useQuestions(app.regId, scoped).data;
  const status = useStatus(app.regId).data;
  const scope = useScope(app.regId).data;
  const lead = !!useMe().data?.lead;
  if (!scoped) return <div className="p-6"><Empty title="No questions yet">Questions appear here once articles of this regulation have been checked.</Empty></div>;
  if (!questions) return <div className="p-6"><Spinner /></div>;
  const open = questions.filter((q) => !q.answer), done = questions.filter((q) => q.answer);
  const running = status?.run?.status === "running" || status?.run?.status === "paused";
  const due = running || (status?.counts?.stale ?? 0) > 0 || (!!scope && !scope.none && scope.outdated);
  return (
    <div className="p-4">
      <div className="flex items-start gap-3 pb-3">
        <p className="min-w-0 flex-1 text-[12.5px] text-ink-2">Where the facts do not settle a verdict, the model asks instead of guessing. An answer is stored as a company fact with its own id; the articles that depended on it are marked for a re-check.</p>
        {due && lead && <span className="flex shrink-0 items-center gap-2"><RunStatus menu={false} /></span>}
        {due && !lead && <span className="max-w-56 shrink-0 text-[12px] text-ink-2">Answers are in. The owner of the assessment re-checks the affected articles.</span>}
      </div>
      {!open.length && <Empty title="No open questions">{done.length ? "Every question has an answer." : lead ? "Questions appear here once articles have been checked." : "No question is addressed to your function."}</Empty>}
      {open.map((q) => <QuestionCard key={q.id} q={q} />)}
      {done.length > 0 && <div className="eyebrow pb-1 pt-4">Answered</div>}
      {done.map((q) => (
        <div key={q.id} className="mb-2 rounded-[10px] border border-line p-3 text-[13px]">
          <div className="text-ink-2">{q.question}</div>
          <div className="mt-1 flex items-start gap-2"><Chip>{q.answer!.factId}</Chip><span>{q.answer!.statement}</span></div>
        </div>
      ))}
    </div>
  );
}

function QuestionCard({ q }: { q: { id: string; question: string; askFunction: string | null; unitId: string | null; unitName: string; articles: Array<{ id: string; label: string }> } }) {
  const app = useApp();
  const [text, setText] = useState("");
  const answer = useAct(() => post(`/regulations/${app.regId}/questions/answer`, { question: q.question, answer: text, unitId: q.unitId }));
  return (
    <div className="mb-2 rounded-[10px] border border-lav bg-lav-soft/40 p-3">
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
          <form className="mt-2 flex gap-1.5" onSubmit={(e) => { e.preventDefault(); if (text.trim()) answer.mutate(); }}>
            <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Answer as a statement about the company" className="h-8 flex-1 rounded-[6px] border border-line bg-paper px-2 text-[13px] outline-none focus:border-ink" />
            <Button variant="primary" busy={answer.isPending} disabled={!text.trim()}>Save as fact</Button>
          </form>
          <ErrorNote error={answer.error} />
        </div>
      </div>
    </div>
  );
}
