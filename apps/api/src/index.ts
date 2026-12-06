import express, { type NextFunction, type Request, type Response } from "express";
import cors from "cors";
import { env } from "./env";
import { CHECK_TASKS, getProvider, modelLabel } from "./llm";
import { api } from "./routes";
import { HttpError } from "./services/org";
import { resumeInterruptedRuns } from "./services/run";

const app = express();
app.use(cors({ origin: true }));
app.use(express.json({ limit: "10mb" }));
app.use("/api", api);

app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : (err as any)?.code === "P2025" ? 404 : 500;
  const message = err instanceof Error ? err.message : String(err);
  if (status === 500) console.error(err);
  res.status(status).json({ error: status === 500 ? `Server error: ${message}` : message });
});

app.listen(env.port, async () => {
  const p = getProvider();
  console.log(`HLIA API on http://localhost:${env.port}  (model provider: ${p.name} / ${modelLabel([...CHECK_TASKS, "regulation_facts", "org_extraction", "handoff_scope", "notification"])})`);
  const resumed = await resumeInterruptedRuns().catch(() => 0);
  if (resumed) console.log(`Resumed ${resumed} interrupted run(s).`);
});
