/**
 * One real call to the configured model, before a full run. It checks the endpoint, the key, the model name
 * and the response format on a tiny question, so a misconfiguration costs one call instead of 277.
 *
 *   pnpm llm:check
 *
 * The answer itself is thrown away; only its shape matters.
 */
import { env } from "./env";
import { getProvider } from "./llm";

const provider = getProvider();
if (env.llmProvider === "mock") {
  console.error("LLM_PROVIDER is mock: there is no endpoint to check. Set it to openai (or ollama) in .env first.");
  process.exit(1);
}

const schema = {
  type: "object",
  properties: {
    state: { type: "string", enum: ["applies", "does_not_apply"] },
    reason: { type: "string" },
  },
  required: ["state", "reason"],
  additionalProperties: false,
};

const model = provider.modelFor("company_check");
console.log(`Checking ${provider.name} / ${model} ...`);

const started = Date.now();
try {
  const answer = await provider.generate({
    task: "company_check",
    model,
    system: "You answer with one JSON object, following the requested schema exactly.",
    user: "A company sells software that classifies support tickets. Does it place an AI system on the market? " +
      'Answer with {"state":"applies"|"does_not_apply","reason":"one short sentence"}.',
    jsonSchema: schema,
    input: {},
  });
  const ms = Date.now() - started;
  const value = answer as { state?: unknown; reason?: unknown } | null;
  if (!value || typeof value !== "object" || typeof value.state !== "string" || typeof value.reason !== "string") {
    throw new Error(`The answer does not have the expected shape: ${JSON.stringify(answer)}`);
  }
  console.log(`OK in ${ms} ms: ${JSON.stringify(answer)}`);
} catch (e) {
  console.error(`FAILED after ${Date.now() - started} ms: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
}
