import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ProviderRequest } from "../types";

/**
 * The provider's own HTTP path, against a throwaway local endpoint. No model and no API key are involved:
 * this checks that the OpenAI-compatible contract is spoken correctly and that a refused response_format
 * falls back instead of failing the run.
 */

const req: ProviderRequest = {
  task: "company_check",
  model: "test-model",
  system: "Answer with one JSON object.",
  user: "Does this article concern the company?",
  jsonSchema: {
    type: "object",
    properties: {
      state: { type: "string", enum: ["applies", "does_not_apply"] },
      reason: { type: "string" },
    },
    required: ["state", "reason"],
    additionalProperties: false,
    $schema: "http://json-schema.org/draft-07/schema#",
  },
  input: {},
};

const SETTINGS = ["LLM_BASE_URL", "LLM_MODEL", "LLM_API_KEY", "LLM_JSON_MODE", "LLM_MAX_TOKENS", "LLM_TIMEOUT_MS", "LLM_REASONING_EFFORT"] as const;

afterEach(() => {
  for (const key of SETTINGS) delete process.env[key];
});

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void | Promise<void>) {
  const server = createServer((incoming, outgoing) => { void handler(incoming, outgoing); });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  return {
    url: `http://127.0.0.1:${port}/v1`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

function bodyOf(incoming: IncomingMessage): Promise<string> {
  return new Promise((resolve) => {
    let text = "";
    incoming.on("data", (chunk) => { text += chunk; });
    incoming.on("end", () => resolve(text));
  });
}

function configure(url: string, reasoningEffort = "") {
  process.env.LLM_BASE_URL = url;
  process.env.LLM_MODEL = "test-model";
  process.env.LLM_API_KEY = "test-key";
  process.env.LLM_JSON_MODE = "json_schema";
  process.env.LLM_MAX_TOKENS = "512";
  process.env.LLM_TIMEOUT_MS = "5000";
  process.env.LLM_REASONING_EFFORT = reasoningEffort;
}

describe("openai-compatible provider over HTTP", () => {
  it("posts to /chat/completions with the schema and returns the parsed answer", async () => {
    const seen: Array<{ url?: string; authorization?: string; body: any }> = [];
    const server = await listen(async (incoming, outgoing) => {
      seen.push({ url: incoming.url, authorization: incoming.headers.authorization, body: JSON.parse(await bodyOf(incoming)) });
      outgoing.writeHead(200, { "content-type": "application/json" });
      outgoing.end(JSON.stringify({ choices: [{ message: { content: '{"state":"applies","reason":"The article names providers."}' } }] }));
    });

    try {
      configure(server.url);
      vi.resetModules();
      const { openaiProvider } = await import("./openai");
      const provider = openaiProvider();
      const answer = await provider.generate(req);

      expect(provider.name).toBe("local");
      expect(answer).toEqual({ state: "applies", reason: "The article names providers." });
      expect(seen[0]!.url).toBe("/v1/chat/completions");
      expect(seen[0]!.authorization).toBe("Bearer test-key");
      expect(seen[0]!.body.model).toBe("test-model");
      expect(seen[0]!.body.max_tokens).toBe(512);
      expect(seen[0]!.body.reasoning_effort).toBeUndefined();
      expect(seen[0]!.body.response_format.type).toBe("json_schema");
      expect(seen[0]!.body.response_format.json_schema.schema.$schema).toBeUndefined();
      expect(seen[0]!.body.messages[0].content).toBe(req.system);
    } finally {
      await server.close();
    }
  });

  it("falls back to json_object, with the schema in the prompt, when the endpoint refuses json_schema", async () => {
    const bodies: any[] = [];
    let calls = 0;
    const server = await listen(async (incoming, outgoing) => {
      bodies.push(JSON.parse(await bodyOf(incoming)));
      calls += 1;
      if (calls === 1) {
        outgoing.writeHead(400, { "content-type": "application/json" });
        outgoing.end(JSON.stringify({ error: { message: "response_format json_schema is not supported" } }));
        return;
      }
      outgoing.writeHead(200, { "content-type": "application/json" });
      outgoing.end(JSON.stringify({ choices: [{ message: { content: '{"state":"applies","reason":"ok"}' } }] }));
    });

    try {
      configure(server.url);
      vi.resetModules();
      const { openaiProvider } = await import("./openai");
      const answer = await openaiProvider().generate(req);

      expect(answer).toEqual({ state: "applies", reason: "ok" });
      expect(bodies).toHaveLength(2);
      expect(bodies[0]!.response_format.type).toBe("json_schema");
      expect(bodies[1]!.response_format.type).toBe("json_object");
      expect(bodies[1]!.messages[0].content).toContain('"state"');
    } finally {
      await server.close();
    }
  });

  it("drops the reasoning budget when the endpoint does not know it, instead of failing the run", async () => {
    const bodies: any[] = [];
    let calls = 0;
    const server = await listen(async (incoming, outgoing) => {
      bodies.push(JSON.parse(await bodyOf(incoming)));
      calls += 1;
      if (calls === 1) {
        outgoing.writeHead(400, { "content-type": "application/json" });
        outgoing.end(JSON.stringify({ error: { message: "Unknown field: reasoning_effort" } }));
        return;
      }
      outgoing.writeHead(200, { "content-type": "application/json" });
      outgoing.end(JSON.stringify({ choices: [{ message: { content: '{"state":"applies","reason":"ok"}' } }] }));
    });

    try {
      configure(server.url, "minimal");
      vi.resetModules();
      const { openaiProvider } = await import("./openai");
      const answer = await openaiProvider().generate(req);

      expect(answer).toEqual({ state: "applies", reason: "ok" });
      expect(bodies).toHaveLength(2);
      expect(bodies[0]!.reasoning_effort).toBe("minimal");
      expect(bodies[1]!.reasoning_effort).toBeUndefined();
      expect(bodies[1]!.response_format.type).toBe("json_schema");
    } finally {
      await server.close();
    }
  });
});
