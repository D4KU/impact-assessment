import { createHash } from "node:crypto";
import { zodToJsonSchema } from "zod-to-json-schema";
import { prisma } from "@hlia/db";
import { env } from "../env";
import type { LlmProvider, PromptDef, TaskName } from "./types";
import { mockProvider } from "./providers/mock";
import { ollamaProvider } from "./providers/ollama";
import { openaiProvider } from "./providers/openai";

/** Register further providers here (for example Claude or Azure OpenAI). */
const PROVIDERS: Record<string, () => LlmProvider> = {
  mock: mockProvider,
  ollama: ollamaProvider,
  // Any OpenAI-compatible endpoint: Gemini, OpenRouter, Groq, DeepSeek, vLLM, LM Studio, ...
  openai: openaiProvider,
  compatible: openaiProvider,
};

let provider: LlmProvider | null = null;
export function getProvider(): LlmProvider {
  if (!provider) {
    const make = PROVIDERS[env.llmProvider];
    if (!make) throw new Error(`Unknown LLM_PROVIDER "${env.llmProvider}". Known: ${Object.keys(PROVIDERS).join(", ")}`);
    provider = make();
  }
  return provider;
}

/** The steps of an article check, in the order they run. */
export const CHECK_TASKS: TaskName[] = ["company_check", "unit_check", "branch_check"];

/**
 * One line that names the model behind a set of steps, for the records that keep a single model name
 * (a run, the regulation facts). Steps on the default model are not listed: "large (branch_check: small)".
 */
export function modelLabel(tasks: TaskName[]): string {
  const p = getProvider();
  const used = tasks.map((t) => [t, p.modelFor(t)] as const);
  if (used.every(([, m]) => m === used[0]![1])) return used[0]![1];
  return `${p.model} (${used.filter(([, m]) => m !== p.model).map(([t, m]) => `${t}: ${m}`).join(", ")})`;
}

/** Questions that are being asked right now, so that two callers with the same input wait for one answer. */
const asking = new Map<string, Promise<unknown>>();

/**
 * Runs one AI step: build the prompt, call the provider, validate the output against the step's schema,
 * retry once with the validation error, and store the call for the trace view.
 *
 * A step marked `reuse` is asked once per input. The key is everything the answer depends on: provider, model,
 * prompt version and the full prompt. A new prompt version or another model therefore asks again; an unchanged
 * question never does. The stored answer still has to pass today's schema.
 */
export async function runTask<I, O>(def: PromptDef<I, O>, input: I, meta: { regNodeId?: string } = {}, onReuse?: () => void): Promise<O> {
  if (!def.reuse) return ask(def, input, meta, null);
  const p = getProvider();
  const hash = createHash("sha256").update([p.name, p.modelFor(def.task), def.version, def.system, def.user(input)].join("\u0000")).digest("hex");
  const waiting = asking.get(hash);
  if (waiting) return waiting as Promise<O>;
  const answer = (async () => {
    const stored = await prisma.llmCall.findFirst({ where: { inputHash: hash, ok: true }, orderBy: { createdAt: "desc" }, select: { output: true } });
    const parsed = stored ? def.schema.safeParse(stored.output) : null;
    // the stored answer was given for this very input, so no model call is made (D55); the caller
    // is told, so a run can report the calls it reused rather than hiding them
    if (parsed?.success) { onReuse?.(); return parsed.data; }
    return ask(def, input, meta, hash);
  })();
  asking.set(hash, answer);
  try { return await answer; } finally { asking.delete(hash); }
}

async function ask<I, O>(def: PromptDef<I, O>, input: I, meta: { regNodeId?: string }, inputHash: string | null): Promise<O> {
  const p = getProvider();
  const model = p.modelFor(def.task);
  const jsonSchema = zodToJsonSchema(def.schema as any, { $refStrategy: "none" }) as Record<string, unknown>;
  let user = def.user(input);
  let lastError = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    const started = Date.now();
    let raw: unknown = null;
    let ok = false;
    try {
      raw = await p.generate({ task: def.task, model, system: def.system, user, jsonSchema, input });
      const parsed = def.schema.safeParse(raw);
      if (parsed.success) {
        ok = true;
        return parsed.data;
      }
      lastError = parsed.error.issues.slice(0, 5).map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      // The schema travels in the prompt on the retry too: a provider that ignores response_format has
      // not seen it, and a model that missed one field is told exactly what the shape is.
      user = `${def.user(input)}\n\nYour previous answer did not match the schema (${lastError}). The answer must match this JSON schema:\n${JSON.stringify(jsonSchema)}\nAnswer again with valid JSON.`;
    } catch (e) {
      lastError = e instanceof Error ? e.message : String(e);
    } finally {
      await prisma.llmCall.create({
        data: {
          task: def.task, provider: p.name, model, promptVersion: def.version,
          regNodeId: meta.regNodeId ?? null, system: def.system, prompt: user,
          output: (raw ?? { error: lastError }) as any, ok, ms: Date.now() - started, inputHash,
        },
      }).catch(() => undefined);
    }
  }
  throw new Error(`${def.task} failed after retry: ${lastError}`);
}
