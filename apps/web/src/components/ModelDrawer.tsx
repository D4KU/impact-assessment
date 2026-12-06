import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { get, type LlmCall } from "../api";
import { useMeta } from "../hooks";
import { Chip, cx, Modal, Spinner } from "./ui";

const STEP: Record<string, string> = {
  org_extraction: "S0 · Read a company document",
  regulation_facts: "S1 · How the company falls under the regulation",
  company_check: "S2 · Article against the company",
  unit_check: "S3 · Article against business units",
  branch_check: "S4 · Functions and processes",
  handoff_scope: "S5 · Project scope text",
  notification: "S6 · Message to a function owner",
};

/** Shows which model answers, the seven prompts it is given, and the latest calls. */
export function ModelDrawer({ onClose }: { onClose: () => void }) {
  const meta = useMeta().data;
  const calls = useQuery({ queryKey: ["trace"], queryFn: () => get<LlmCall[]>("/trace") }).data;
  const [sel, setSel] = useState(0);
  if (!meta) return <Modal title="Model" onClose={onClose}><Spinner /></Modal>;
  const p = meta.prompts[sel];
  return (
    <Modal wide title="Model, prompts and calls" onClose={onClose}>
      <div className="rounded-[6px] border border-line bg-panel px-3 py-2 text-[13px]">
        <div className="flex items-center gap-2"><Chip tone="ink">{meta.provider}</Chip><span className="mono text-[12px]">{meta.model}</span></div>
        <p className="mt-1.5 text-[12.5px] text-ink-2">
          {meta.provider === "mock"
            ? "The mock provider stands in for a model: it answers each step with keyword heuristics, in the same schema a model must return. The prompts below are the real ones; they are built, logged and ready, and a model provider reads them unchanged. Switch with LLM_PROVIDER in .env."
            : "Every step below sends its prompt to this model and validates the answer against a schema, with one retry. A step can have its own model (LLM_MODEL_<STEP> in .env); it is then named on the step."}
        </p>
      </div>
      <div className="mt-4 grid grid-cols-[250px_minmax(0,1fr)] gap-4">
        <div>
          <div className="eyebrow pb-1.5">Steps</div>
          {meta.prompts.map((x, i) => (
            <button key={x.task} onClick={() => setSel(i)} className={cx("mb-1 block w-full rounded-[6px] border px-2 py-1.5 text-left", i === sel ? "border-ink" : "border-line hover:border-ink")}>
              <div className="text-[12.5px]">{STEP[x.task] ?? x.task}</div>
              <div className="mono text-[10.5px] text-ink-2">{x.version}{x.model !== meta.model ? ` · ${x.model}` : ""}</div>
            </button>
          ))}
        </div>
        <div className="min-w-0">
          <div className="eyebrow pb-1.5">System prompt · {p?.version} · answered by {p?.model}</div>
          <pre className="mono scroll max-h-[300px] whitespace-pre-wrap rounded-[6px] bg-panel p-2.5 text-[11px] leading-relaxed">{p?.system}</pre>
          <div className="eyebrow pb-1.5 pt-4">Latest calls</div>
          <div className="scroll max-h-40 rounded-[6px] border border-line">
            {!calls ? <div className="p-2"><Spinner /></div> : !calls.length ? <div className="p-2 text-[12.5px] text-ink-2">No call yet.</div> : calls.map((c) => (
              <div key={c.id} className="flex items-center gap-2 border-b border-line/60 px-2 py-1 text-[12px] last:border-0">
                <span className="mono w-32 shrink-0 text-[10.5px]">{c.task}</span>
                <span className="min-w-0 flex-1 truncate text-ink-2">{c.regNodeId ?? ""}</span>
                <span className="mono text-[10.5px] text-ink-2">{c.ms} ms</span>
                <Chip tone={c.ok ? "plain" : "warn"}>{c.ok ? "valid" : "rejected"}</Chip>
              </div>
            ))}
          </div>
        </div>
      </div>
    </Modal>
  );
}
