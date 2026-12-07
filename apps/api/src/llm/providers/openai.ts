import { env } from "../../env";
import type { LlmProvider, ProviderRequest } from "../types";

/**
 * Any service that speaks the OpenAI chat-completions API: Gemini's compatibility endpoint, OpenRouter,
 * Groq, DeepSeek, Together, vLLM, LM Studio, ...
 *
 * Configure the provider with LLM_BASE_URL, LLM_API_KEY and LLM_MODEL. There is no per-vendor code: the
 * endpoint is read from the environment, and the model can differ per step through LLM_MODEL_<STEP>.
 */

export type JsonMode = "json_schema" | "json_object" | "none";

/**
 * JSON Schema keywords that providers' structured-output subsets reject. Zod validates the answer again,
 * so dropping them only widens compatibility; it does not weaken the contract.
 */
const DROPPED_KEYWORDS = new Set([
  "$schema", "$id", "$ref", "$defs", "definitions",
  "minLength", "maxLength", "minimum", "maximum", "exclusiveMinimum", "exclusiveMaximum", "multipleOf",
  "pattern", "format", "default", "examples", "title",
]);

/** The schema as a provider's constrained decoder expects it: no meta keywords, closed objects. */
export function cleanSchema(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(cleanSchema);
  if (!value || typeof value !== "object") return value;
  const out: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value as Record<string, unknown>)) {
    if (!DROPPED_KEYWORDS.has(key)) out[key] = cleanSchema(child);
  }
  if (out.properties && typeof out.properties === "object" && !Array.isArray(out.properties)) {
    out.additionalProperties = false;
  }
  // A nullable field arrives as type: ["string", "null"]; provider schema subsets prefer anyOf.
  if (Array.isArray(out.type) && out.type.includes("null")) {
    const types = (out.type as unknown[]).filter((t) => t !== "null");
    delete out.type;
    out.anyOf = [...types.map((type) => ({ type })), { type: "null" }];
  }
  return out;
}

/** Plain JSON, fenced JSON, or JSON after a sentence of prose: all three come out of real models. */
export function parseContent(content: unknown): unknown {
  const text = typeof content === "string"
    ? content
    : Array.isArray(content)
      ? content.map((part) => typeof part === "string" ? part : typeof (part as { text?: unknown })?.text === "string" ? (part as { text: string }).text : "").join("")
      : "";
  if (!text.trim()) throw new Error("The model returned an empty message.");

  const unfenced = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  try { return JSON.parse(unfenced); } catch { /* try the outermost object below */ }

  const start = unfenced.indexOf("{");
  const end = unfenced.lastIndexOf("}");
  if (start >= 0 && end > start) {
    try { return JSON.parse(unfenced.slice(start, end + 1)); } catch { /* fall through */ }
  }
  throw new Error(`The model output is not JSON: ${text.slice(0, 200)}`);
}

/**
 * The request body for one step. In json_schema mode the schema is sent as response_format; in the
 * narrower json_object and none modes it has to travel inside the prompt, or the model never sees it.
 */
export function requestBody(req: ProviderRequest, mode: JsonMode, maxTokens: number, reasoningEffort = ""): Record<string, unknown> {
  const schema = cleanSchema(req.jsonSchema);
  const system = mode === "json_schema"
    ? req.system
    : `${req.system}\n\nThe JSON schema of the expected answer:\n${JSON.stringify(schema)}`;
  const body: Record<string, unknown> = {
    model: req.model,
    messages: [
      { role: "system", content: system },
      { role: "user", content: req.user },
    ],
    temperature: 0,
    max_tokens: maxTokens,
  };
  if (reasoningEffort) body.reasoning_effort = reasoningEffort;
  if (mode === "json_schema") {
    body.response_format = { type: "json_schema", json_schema: { name: req.task, schema } };
  } else if (mode === "json_object") {
    body.response_format = { type: "json_object" };
  }
  return body;
}

/** A name for the record and the model chip, taken from the host so "gemini" does not show up as "openai". */
export function providerName(baseUrl: string): string {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    if (host.includes("generativelanguage") || host === "aiplatform.googleapis.com") return "gemini";
    if (host.includes("openrouter")) return "openrouter";
    if (host.includes("groq")) return "groq";
    if (host.includes("deepseek")) return "deepseek";
    if (host.includes("mistral")) return "mistral";
    if (host.includes("together")) return "together";
    if (host.includes("openai")) return "openai";
    if (host === "localhost" || host === "127.0.0.1" || host === "host.docker.internal") return "local";
  } catch { /* not a URL: fall through to the generic name */ }
  return "openai-compatible";
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function openaiProvider(): LlmProvider {
  const baseUrl = env.llmBaseUrl.trim().replace(/\/+$/, "");
  if (!baseUrl) throw new Error(
    "LLM_BASE_URL is not set. For Gemini use https://generativelanguage.googleapis.com/v1beta/openai; " +
    "for OpenRouter https://openrouter.ai/api/v1.",
  );
  if (!env.llmModel || env.llmModel === "mock-heuristics-v1") throw new Error(
    "LLM_MODEL still names the mock. Set it to the model to call, for example gemini-3.1-flash-lite.",
  );

  const name = providerName(baseUrl);
  let mode: JsonMode = env.llmJsonMode === "json_object" || env.llmJsonMode === "none" ? env.llmJsonMode : "json_schema";
  const url = `${baseUrl}/chat/completions`;

  return {
    name,
    model: env.llmModel,
    modelFor: (task) => env.llmModelFor(task),
    async generate(req: ProviderRequest): Promise<unknown> {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (env.llmApiKey) headers.Authorization = `Bearer ${env.llmApiKey}`;
      let reasoningEffort = env.llmReasoningEffort;
      let retries = 0;
      let lastError = "";

      // A few attempts cover the one-time format/effort negotiations as well as transient failures.
      for (let attempt = 0; attempt < 6; attempt++) {
        let res: Response;
        try {
          res = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify(requestBody(req, mode, env.llmMaxTokens, reasoningEffort)),
            signal: AbortSignal.timeout(env.llmTimeoutMs),
          });
        } catch (e) {
          lastError = e instanceof Error ? e.message : String(e);
          if (retries < 2) { retries += 1; await sleep(1000 * retries); continue; }
          throw new Error(`${name} request failed: ${lastError}`);
        }

        const text = await res.text();
        if (res.ok) {
          let data: { choices?: Array<{ message?: { content?: unknown } }> };
          try { data = JSON.parse(text); } catch {
            throw new Error(`${name} returned a non-JSON HTTP body: ${text.slice(0, 300)}`);
          }
          return parseContent(data.choices?.[0]?.message?.content);
        }

        lastError = `${res.status} ${text.slice(0, 500)}`;

        // The reasoning budget is only a cost hint. A provider that does not know reasoning_effort gets a
        // request without it rather than a failed run.
        const effortRefused = (res.status === 400 || res.status === 422) && reasoningEffort !== "" &&
          /reasoning|thinking/i.test(text);
        if (effortRefused) { reasoningEffort = ""; continue; }

        // A provider that does not support the richer response format says so in a 400/422. Ask for plain
        // JSON next, and if even that is refused, fall back to "the schema is in the prompt".
        const formatRefused = (res.status === 400 || res.status === 422) &&
          /response_format|json_schema|json_object|structured|schema/i.test(text);
        if (formatRefused) {
          if (mode === "json_schema") { mode = "json_object"; continue; }
          if (mode === "json_object") { mode = "none"; continue; }
        }

        if ((res.status === 429 || res.status >= 500) && retries < 2) {
          retries += 1;
          const retryAfter = Number(res.headers.get("retry-after")) || 0;
          await sleep(retryAfter > 0 ? Math.min(retryAfter * 1000, 30_000) : 1000 * retries);
          continue;
        }
        throw new Error(`${name} returned ${lastError}`);
      }
      throw new Error(`${name} request failed after retries: ${lastError}`);
    },
  };
}
