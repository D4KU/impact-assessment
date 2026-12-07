import { describe, expect, it } from "vitest";
import type { ProviderRequest } from "../types";
import { cleanSchema, parseContent, providerName, requestBody } from "./openai";

const req: ProviderRequest = {
  task: "company_check",
  model: "test-model",
  system: "Answer with one JSON object.",
  user: "Does this article concern the company?",
  jsonSchema: {
    type: "object",
    properties: {
      state: { type: "string", enum: ["applies", "does_not_apply"] },
      reason: { type: "string", minLength: 5, description: "One sentence" },
    },
    required: ["state", "reason"],
    additionalProperties: false,
    $schema: "http://json-schema.org/draft-07/schema#",
  },
  input: {},
};

describe("openai-compatible provider", () => {
  it("drops schema keywords that structured-output decoders reject, and keeps the validator in charge", () => {
    const schema = cleanSchema(req.jsonSchema) as any;
    expect(schema.$schema).toBeUndefined();
    expect(schema.properties.reason.minLength).toBeUndefined();
    expect(schema.properties.reason.description).toBe("One sentence");
    expect(schema.additionalProperties).toBe(false);
  });

  it("turns a nullable type array into anyOf, which provider schema subsets understand", () => {
    const schema = cleanSchema({ type: "object", properties: { note: { type: ["string", "null"], description: "maybe" } }, required: ["note"] }) as any;
    expect(schema.properties.note.type).toBeUndefined();
    expect(schema.properties.note.anyOf).toEqual([{ type: "string" }, { type: "null" }]);
    expect(schema.properties.note.description).toBe("maybe");
  });

  it("sends the schema as response_format in json_schema mode", () => {
    const body = requestBody(req, "json_schema", 4096);
    expect(body.response_format).toEqual({
      type: "json_schema",
      json_schema: { name: "company_check", schema: expect.objectContaining({ type: "object" }) },
    });
    expect((body.messages as Array<{ content: string }>)[0]!.content).toBe(req.system);
  });

  it("puts the schema in the prompt when only json_object is supported", () => {
    const body = requestBody(req, "json_object", 4096);
    expect(body.response_format).toEqual({ type: "json_object" });
    expect((body.messages as Array<{ content: string }>)[0]!.content).toContain('"state"');
    expect((body.messages as Array<{ content: string }>)[0]!.content).not.toContain("$schema");
  });

  it("leaves response_format out in none mode, with the schema still in the prompt", () => {
    const body = requestBody(req, "none", 4096);
    expect(body.response_format).toBeUndefined();
    expect((body.messages as Array<{ content: string }>)[0]!.content).toContain('"reason"');
  });

  it("passes an optional reasoning budget, and leaves it out otherwise", () => {
    expect(requestBody(req, "json_schema", 4096, "minimal").reasoning_effort).toBe("minimal");
    expect(requestBody(req, "json_schema", 4096).reasoning_effort).toBeUndefined();
  });

  it("reads plain, fenced, prose-wrapped and multi-part JSON answers", () => {
    expect(parseContent('{"state":"applies"}')).toEqual({ state: "applies" });
    expect(parseContent('```json\n{"state":"applies"}\n```')).toEqual({ state: "applies" });
    expect(parseContent('Here is the answer:\n{"state":"applies"}')).toEqual({ state: "applies" });
    expect(parseContent([{ type: "text", text: '{"state":"applies"}' }])).toEqual({ state: "applies" });
  });

  it("rejects an answer that is not JSON", () => {
    expect(() => parseContent("I think it applies.")).toThrow(/not JSON/);
    expect(() => parseContent("")).toThrow(/empty/);
  });

  it("names the endpoint from its host, so the model chip is not always 'openai'", () => {
    expect(providerName("https://generativelanguage.googleapis.com/v1beta/openai")).toBe("gemini");
    expect(providerName("https://openrouter.ai/api/v1")).toBe("openrouter");
    expect(providerName("https://api.groq.com/openai/v1")).toBe("groq");
    expect(providerName("http://localhost:1234/v1")).toBe("local");
    expect(providerName("https://llm.example.com/v1")).toBe("openai-compatible");
  });
});
