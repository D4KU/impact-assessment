import { config } from "dotenv";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(here, "../../..");
const envFile = join(REPO_ROOT, ".env");
if (existsSync(envFile)) config({ path: envFile });

export const env = {
  port: Number(process.env.API_PORT ?? 3001),
  webOrigin: process.env.WEB_ORIGIN ?? "http://localhost:5173",
  dataDir: process.env.DATA_DIR ?? join(REPO_ROOT, "data"),
  llmProvider: (process.env.LLM_PROVIDER ?? "mock").toLowerCase(),
  llmModel: process.env.LLM_MODEL ?? "mock-heuristics-v1",
  /**
   * LLM_MODEL_<STEP> names another model for one step, for example LLM_MODEL_BRANCH_CHECK for the many small
   * decisions on functions and processes. Without it the step uses LLM_MODEL.
   */
  llmModelFor: (task: string) => process.env[`LLM_MODEL_${task.toUpperCase()}`]?.trim() || (process.env.LLM_MODEL ?? "mock-heuristics-v1"),
  /**
   * Set to 1 to re-enable the unit-agnostic S4 prompt. The unit is then left out, so units with the same
   * functions share one stored answer instead of each having its own verdict explanation in the check tree.
   */
  branchCheckUnitAgnostic: process.env.LLM_BRANCH_CHECK_UNIT_AGNOSTIC === "1",
  mockLatencyMs: Number(process.env.MOCK_LATENCY_MS ?? 120),
  /** Articles checked in parallel. Keep at 1 for a local model on one GPU; 4 to 8 suits a hosted cheap model. */
  runConcurrency: Math.max(1, Number(process.env.RUN_CONCURRENCY ?? 2)),
  /**
   * Any OpenAI-compatible API (Gemini, OpenRouter, Groq, DeepSeek, vLLM, LM Studio, ...):
   * LLM_PROVIDER=openai with the endpoint, key and model below. No per-vendor code.
   */
  llmBaseUrl: process.env.LLM_BASE_URL ?? "",
  llmApiKey: process.env.LLM_API_KEY ?? "",
  /** Sent as max_tokens: every step answers with one JSON object, so a small cap is enough. */
  llmMaxTokens: Math.max(256, Number(process.env.LLM_MAX_TOKENS) || 4096),
  /** json_schema is best; json_object and none are fallbacks for providers that refuse the richer format. */
  llmJsonMode: (process.env.LLM_JSON_MODE ?? "json_schema").toLowerCase(),
  llmTimeoutMs: Math.max(1000, Number(process.env.LLM_TIMEOUT_MS) || 120_000),
  /** Optional reasoning budget: "minimal" keeps a thinking model's billed output down on a mechanical task. */
  llmReasoningEffort: process.env.LLM_REASONING_EFFORT?.trim() ?? "",
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434",
  ollamaNumCtx: Number(process.env.OLLAMA_NUM_CTX ?? 16384),
};
