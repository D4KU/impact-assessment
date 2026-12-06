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
  mockLatencyMs: Number(process.env.MOCK_LATENCY_MS ?? 120),
  /** Articles checked in parallel. Keep at 1 for a local model on one GPU. */
  runConcurrency: Math.max(1, Number(process.env.RUN_CONCURRENCY ?? 2)),
  ollamaBaseUrl: process.env.OLLAMA_BASE_URL ?? "http://localhost:11434",
  ollamaNumCtx: Number(process.env.OLLAMA_NUM_CTX ?? 16384),
};
