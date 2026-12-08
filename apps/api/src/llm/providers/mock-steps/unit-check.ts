/** S3: business-unit check. Does the unit carry what brings the company under the article, and does the duty reach it? */
import type { OpenQuestion, UnitCheckResult } from "@hlia/shared";
import type { UnitCheckIn } from "../../types";
import { countAll } from "../mock-knowledge";
import { an, addressedRoles, rolesFrom, topicHits, viaUnit } from "./shared";

export function unitCheck(i: UnitCheckIn): UnitCheckResult {
  const text = `${i.article.title}\n${i.article.text}`;
  const mentionsAi = /\bAI systems?\b/.test(text);
  const highRisk = countAll(text, "high-risk") > 0;
  const gpai = countAll(text, "general-purpose AI model") >= 3;
  const groupTopics = topicHits(i.article.title, i.article.text).filter((h) => h.topic.group);
  const roles = rolesFrom(i.regulation.title, i.regulationFacts);
  // only an article that puts a duty on someone has addressees to compare the units with
  const addressed = i.nature === "obligation" ? addressedRoles(i.article, roles, i.nature) : [];
  const heldAddressed = addressed.filter((r) => r.state === "held");

  return {
    units: i.units.map((u) => {
      const withTag = (t: string) => u.facts.filter((f) => f.tags.includes(t));
      const base = { unitId: u.unitId, citedFactIds: [] as string[], confidence: "medium" as const, openQuestions: [] as OpenQuestion[] };

      // step 1: does the unit carry what brings the company under this article?
      if (u.kind !== "group") {
        if (i.nature === "obligation" && heldAddressed.length && !heldAddressed.some((r) => viaUnit(r, u))) {
          return { ...base, state: "does_not_apply" as const, confidence: "high" as const, citedFactIds: [...new Set(heldAddressed.flatMap((r) => r.facts.map((f) => f.id)))].slice(0, 3),
            reason: `The article addresses ${heldAddressed.map((r) => `${r.name}s`).join(", ")}. The company is not ${heldAddressed.map((r) => an(r.name)).join(" or ")} through this unit.` };
        }
        if (i.nature === "scope_or_definition" && !roles.some((r) => viaUnit(r, u))) {
          return { ...base, state: "does_not_apply" as const, reason: "No fact places this unit under the regulation." };
        }
      }

      if (u.kind === "group") {
        const deployer = addressed.some((r) => viaUnit(r, u));
        if (deployer) return { ...base, state: "applies" as const, citedFactIds: withTag("uses-ai-internally").map((f) => f.id), reason: "The duty attaches to the company's own use of such systems, which is organised at group level." };
        if (groupTopics.length) return { ...base, state: "applies" as const, reason: `Touches a company-level concern: ${groupTopics.slice(0, 2).map((h) => h.topic.label).join(", ")}.` };
        return { ...base, state: "does_not_apply" as const, reason: "The duty attaches to products, not to the company as an organisation." };
      }
      if (i.nature === "scope_or_definition") {
        return { ...base, state: "applies" as const, confidence: "high" as const, citedFactIds: withTag("places-on-eu-market").map((f) => f.id), reason: "Context for the unit's obligations under this regulation." };
      }
      const noAi = withTag("not:ai-in-product");
      if (mentionsAi && noAi.length) {
        return { ...base, state: "does_not_apply" as const, confidence: "high" as const, citedFactIds: noAi.map((f) => f.id), reason: "The unit's portfolio contains no AI function, so the article has nothing to attach to." };
      }
      if (gpai) {
        return { ...base, state: "does_not_apply" as const, reason: "The article concerns general-purpose AI models. The unit does not develop any." };
      }
      const cls = withTag("device-class");
      if (mentionsAi && highRisk && !cls.length) {
        const ra = "Regulatory Affairs";
        return { ...base, state: "needs_info" as const, confidence: "low" as const, citedFactIds: withTag("ai-in-product").map((f) => f.id),
          reason: "The article depends on whether the unit's AI software counts as high-risk. No fact states the device class or whether a notified body is involved.",
          openQuestions: [{ question: `Which MDR class does the AI-enabled software of ${u.name} have, and does its conformity assessment involve a notified body?`, topic: "device-class", askFunction: ra }] };
      }
      const cited = [...withTag("ai-in-product"), ...(highRisk ? cls : []), ...withTag("places-on-eu-market")].slice(0, 3).map((f) => f.id);
      return { ...base, state: "applies" as const, citedFactIds: cited,
        reason: mentionsAi
          ? `The unit places products with AI functions on the EU market${highRisk && cls.length ? ", and their device class brings a notified body into conformity assessment" : ""}.`
          : "The unit places products covered by this regulation on the EU market." };
    }),
  };
}
