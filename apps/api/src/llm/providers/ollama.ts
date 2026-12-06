import { env } from "../../env";
import type { LlmProvider, ProviderRequest } from "../types";

/**
 * A local model through Ollama's chat endpoint, with the output constrained to the step's JSON schema.
 * Ollama runs on the host (it needs the GPU); from a container it is reached at host.docker.internal.
 *
 * Not exercised yet: the app ships with the mock provider as default. Switch with LLM_PROVIDER=ollama.
 */
export function ollamaProvider(): LlmProvider {
  return {
    name: "ollama",
    model: env.llmModel,
    modelFor: (task) => env.llmModelFor(task),
    async generate(req: ProviderRequest): Promise<unknown> {
      const res = await fetch(`${env.ollamaBaseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: req.model,
          stream: false,
          think: false,
          format: req.jsonSchema,
          options: { temperature: 0, seed: 42, num_ctx: env.ollamaNumCtx },
          messages: [
            { role: "system", content: req.system },
            { role: "user", content: req.user },
          ],
        }),
      });
      if (!res.ok) throw new Error(`Ollama returned ${res.status}: ${(await res.text()).slice(0, 300)}`);
      const data = (await res.json()) as { message?: { content?: string } };
      const content = data.message?.content ?? "";
      try {
        return JSON.parse(content);
      } catch {
        throw new Error(`Model output is not JSON: ${content.slice(0, 200)}`);
      }
    },
  };
}
