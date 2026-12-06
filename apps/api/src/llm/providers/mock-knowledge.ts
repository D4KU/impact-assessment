/**
 * Keyword tables for the mock provider. None of this is used when a real model is configured.
 */

/** Categories of addressee the mock recognises by name. A model reads the regulation's definitions instead. */
export function roleTerms(regulationTitle: string): string[] {
  return /artificial intelligence/i.test(regulationTitle)
    ? ["provider", "deployer", "authorised representative", "importer", "distributor", "operator", "downstream provider"]
    : ["manufacturer", "authorised representative", "importer", "distributor", "economic operator"];
}
const ALL_ROLE_TERMS = ["authorised representative", "downstream provider", "economic operator", "provider", "deployer", "importer", "distributor", "manufacturer", "operator"];
/** Terms that stand for several others. */
export const UMBRELLA_TERMS = ["operator", "economic operator"];

/**
 * Annotations derived from the wording of a company fact. The mock decides from these; a model reads the statement.
 * `aboutRegulation`: the fact says how the company falls under one regulation ("is a provider", "is not an importer").
 */
export function tagFact(statement: string, aboutRegulation = false): string[] {
  let s = statement.toLowerCase();
  const tags = new Set<string>();
  const has = (re: RegExp) => re.test(s);

  if (aboutRegulation) {
    // the classification stands before the colon; what follows explains it
    const head = s.split(":")[0];
    if (/\bnot in scope\b|\bout of scope\b/.test(head)) tags.add("not:in-scope");
    else if (/\bin scope\b/.test(head)) tags.add("in-scope");
    for (const part of head.split(/\bbut\b|;/)) {
      const neg = part.search(/\b(not|neither|nor|no)\b/);
      for (const term of ALL_ROLE_TERMS) {
        const at = part.search(roleRegex(term));
        if (at >= 0) tags.add(`${neg >= 0 && neg < at ? "not-role" : "role"}:${term}`);
      }
    }
    return [...tags];
  }

  // an answer to a question: "<question> Answer: <answer>". A bare yes or no takes its meaning from the question.
  const qa = s.match(/^([\s\S]*)\sanswer:\s*([\s\S]*)$/);
  if (qa) {
    const [, question, answer] = qa;
    const yes = /^(yes|ja)\b/.test(answer), no = /^(no|none|nein)\b/.test(answer);
    if (yes || no) {
      if (/importer/.test(question)) tags.add(no ? "not:imports" : "imports");
      if (/distributor/.test(question)) tags.add(no ? "not:distributes" : "distributes");
    }
    s = answer;
  }

  if (has(/\b(places?|placing|markets?|sells?)\b.*\b(eu|union|europe)/)) tags.add("places-on-eu-market");
  if (has(/legal manufacturer|as manufacturer/)) tags.add("manufacturer");
  if (has(/notified body/)) tags.add("notified-body");
  const cls = s.match(/class (iii|iib|iia|i)\b/);
  if (cls) tags.add(`device-class`);
  if (has(/established in .*(netherlands|member state|union|germany|france)/)) tags.add("eu-established");

  const aiWord = /\b(ai|artificial intelligence|machine[- ]learning|deep[- ]learning)\b/;
  const negatedAi = /\b(no|not|without)\b[^.]{0,60}\b(ai|machine learning|artificial intelligence)\b/;
  if (has(/does not develop general-purpose ai/)) tags.add("not:gpai-provider");
  else if (has(/uses? ai (tools|systems)? ?internally|ai tools internally|internal(ly)? use of ai/)) tags.add("uses-ai-internally");
  else if (has(/does not distribute/)) tags.add("not:distributes");
  else if (has(/does not import/)) tags.add("not:imports");
  else if (has(negatedAi)) tags.add("not:ai-in-product");
  else if (has(aiWord) && has(/software|product|device|system|function|reconstruction|tracking|measurement/)) tags.add("ai-in-product");

  if (has(/\bimports?\b/) && !has(/does not import/)) tags.add("imports");
  if (has(/\bdistributes?\b/) && !has(/does not distribute/)) tags.add("distributes");
  if (has(/authori[sz]ed representative for/)) tags.add("authorised-rep");
  if (has(/train(s|ing)?\b.*\bdata|data sets?/)) tags.add("training-data");
  return [...tags];
}

/** Terms that mark public bodies in EU regulations. */
export const PUBLIC_BODY_TERMS: RegExp[] = [
  /\bthe commission\b/gi, /\bmember states?\b/gi, /\bai office\b/gi, /\bthe board\b/gi,
  /\b(national )?competent authorit(y|ies)\b/gi, /\bmarket surveillance authorit(y|ies)\b/gi,
  /\bnotifying authorit(y|ies)\b/gi, /\bnotified bod(y|ies)\b/gi, /\bscientific panel\b/gi,
  /\badvisory forum\b/gi, /\bdata protection supervisor\b/gi, /\bmdcg\b/gi, /\bexpert panels?\b/gi,
  /\beuropean parliament\b/gi,
];

export type Topic = {
  id: string; label: string;
  /** phrases looked for in the article */
  article: string[];
  /** function type keys that own the topic */
  functions: string[];
  /** words looked for in process names and descriptions */
  process: string[];
  /** true when the topic is a company-level concern */
  group?: boolean;
};

export const TOPICS: Topic[] = [
  { id: "risk", label: "risk management", article: ["risk management", "residual risk", "risk analysis"], functions: ["quality", "rd"], process: ["risk management", "risk analysis"] },
  { id: "data", label: "data and data governance", article: ["data governance", "training, validation and testing", "data sets", "training data"], functions: ["rd", "privacy"], process: ["data governance", "training data", "data sets", "model training"] },
  { id: "techdoc", label: "technical documentation", article: ["technical documentation"], functions: ["ra", "rd"], process: ["technical documentation"] },
  { id: "records", label: "record-keeping and logs", article: ["record-keeping", "automatically generated logs", "logging", "keep the logs", "documentation keeping"], functions: ["rd", "quality"], process: ["logging", "record-keeping", "retention", "logs"] },
  { id: "transparency", label: "information to users", article: ["instructions for use", "transparency", "information to deployers", "informed that they are interacting", "label"], functions: ["marketing", "rd"], process: ["instructions for use", "labels", "transparency", "customer-facing"] },
  { id: "oversight", label: "human oversight", article: ["human oversight", "overseen by natural persons"], functions: ["rd", "clinical"], process: ["human oversight", "human factors", "usability"] },
  { id: "robustness", label: "accuracy, robustness and cybersecurity", article: ["accuracy, robustness", "cybersecurity", "robustness", "resilient"], functions: ["rd", "security"], process: ["accuracy", "robustness", "cybersecurity", "vulnerability"] },
  { id: "qms", label: "quality management system", article: ["quality management system", "written policies, procedures"], functions: ["quality"], process: ["quality manual", "audit", "procedures and their control"] },
  { id: "conformity", label: "conformity assessment", article: ["conformity assessment", "declaration of conformity", "ce marking", "certificate"], functions: ["ra"], process: ["conformity assessment", "declaration of conformity", "ce marking", "certificates"] },
  { id: "registration", label: "registration", article: ["registration", "eu database", "register themselves"], functions: ["ra"], process: ["registration", "databases"] },
  { id: "pms", label: "post-market monitoring", article: ["post-market monitoring", "post-market surveillance", "serious incident", "corrective action", "withdraw", "recall"], functions: ["quality", "pms"], process: ["post-market", "serious incident", "corrective action", "complaints", "recall"] },
  { id: "change", label: "changes to released products", article: ["substantial modification", "substantially modified"], functions: ["rd", "ra"], process: ["changes to released", "substantial modification"] },
  { id: "clinical", label: "testing and clinical evidence", article: ["testing in real world conditions", "real-world conditions", "clinical investigation", "clinical evaluation", "informed consent"], functions: ["clinical"], process: ["clinical", "real-world"] },
  { id: "standards", label: "standards and guidance", article: ["harmonised standards", "common specifications", "codes of practice", "guidelines"], functions: ["ra"], process: ["standards", "guidance", "regulatory strategy"] },
  { id: "authorities", label: "cooperation with authorities", article: ["cooperate with", "cooperation with the competent", "upon a reasoned request", "provide that authority"], functions: ["ra"], process: ["competent authorities", "notified bodies", "authorities"] },
  { id: "supply", label: "supply chain and third parties", article: ["importers", "distributors", "authorised representative", "third party that supplies", "along the ai value chain", "suppliers"], functions: ["procurement", "ra"], process: ["suppliers", "third parties", "supply chain"], group: true },
  { id: "literacy", label: "AI literacy and staff competence", article: ["ai literacy", "sufficient level of", "training and authority", "necessary competence"], functions: ["rai", "people"], process: ["literacy", "training and competence", "competence"], group: true },
  { id: "privacy", label: "personal data and fundamental rights", article: ["personal data", "data protection", "fundamental rights impact", "special categories"], functions: ["privacy"], process: ["personal data", "data protection", "fundamental rights"], group: true },
  { id: "legal", label: "penalties, liability and confidentiality", article: ["penalties", "administrative fines", "liability", "confidentiality", "right to lodge a complaint"], functions: ["legal"], process: ["penalties", "liability", "confidentiality", "fines"], group: true },
  { id: "governance", label: "AI governance", article: ["codes of conduct", "prohibited", "ai practices", "voluntary application"], functions: ["rai", "legal"], process: ["codes of conduct", "inventory", "ai policy"], group: true },
  { id: "deployer", label: "own use of AI systems", article: ["deployers shall", "deployer shall", "use such systems in accordance", "workers' representatives", "employment"], functions: ["it", "people", "rai"], process: ["internal software tools", "hiring", "ai systems used by employees"], group: true },
];

export function countAll(text: string, phrase: string): number {
  const re = new RegExp(phrase.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  return (text.match(re) ?? []).length;
}

/** Regex for a role name including its plural. */
export function roleRegex(name: string): RegExp {
  const n = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const plural = /y$/.test(n) ? n.replace(/y$/, "(y|ies)") : `${n}s?`;
  return new RegExp(`\\b${plural}\\b`, "gi");
}
