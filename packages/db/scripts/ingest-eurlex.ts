/**
 * Parses EUR-Lex HTML (Official Journal layout, "oj-*" classes) into a tree of
 * chapters, sections, articles and annexes.
 *
 * Usage: pnpm ingest            (reads data/regulations/source-*.html, writes *.json)
 *        pnpm ingest -- --fetch (downloads the HTML first)
 *
 * The app never fetches at run time; the JSON output is committed.
 */
import * as cheerio from "cheerio";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DATA = join(dirname(fileURLToPath(import.meta.url)), "../../../data/regulations");

const SOURCES = [
  {
    id: "eu-ai-act",
    title: "Regulation (EU) 2024/1689 laying down harmonised rules on artificial intelligence (Artificial Intelligence Act)",
    shortTitle: "EU AI Act",
    celex: "32024R1689",
    sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=OJ:L_202401689",
    order: 1,
  },
  {
    id: "eu-mdr",
    title: "Regulation (EU) 2017/745 on medical devices (Medical Device Regulation)",
    shortTitle: "EU MDR",
    celex: "32017R0745",
    sourceUrl: "https://eur-lex.europa.eu/legal-content/EN/TXT/HTML/?uri=CELEX:32017R0745",
    order: 2,
  },
];

type Node = {
  id: string; parentId: string | null; kind: "chapter" | "section" | "article" | "annex";
  number: string; label: string; title: string; text: string; order: number;
};

const clean = (s: string) => s.replace(/ /g, " ").replace(/\s+/g, " ").trim();

function sentenceCase(s: string): string {
  if (s !== s.toUpperCase()) return s;
  const lower = s.toLowerCase();
  return (lower.charAt(0).toUpperCase() + lower.slice(1))
    .replace(/\bai\b/g, "AI").replace(/\beu\b/g, "EU").replace(/\bunion\b/g, "Union")
    .replace(/\bcommission\b/g, "Commission").replace(/\bmember states\b/g, "Member States");
}

function parse(regId: string, html: string): Node[] {
  const $ = cheerio.load(html);
  const nodes: Node[] = [];
  let chapter: Node | null = null;
  let section: Node | null = null;
  let current: Node | null = null; // article or annex that collects text
  let awaitingTitleFor: Node | null = null;
  let pendingEnum = "";
  let started = false;

  const push = (n: Omit<Node, "order">): Node => {
    const node = { ...n, order: nodes.length };
    nodes.push(node);
    return node;
  };

  $("p, td > span").each((_, el) => {
    const $el = $(el);
    // a <p> that only wraps another collected element would double its text
    if (el.tagName === "span" && $el.closest("p").length) return;
    const cls = $el.attr("class") ?? "";
    const text = clean($el.text());
    if (!text) return;
    if (/oj-note|oj-hd-|oj-doc-end/.test(cls)) return;

    if (/oj-ti-section-1/.test(cls)) {
      started = true;
      current = null;
      const m = text.match(/^(CHAPTER|SECTION|TITLE|PART)\s+([\dIVXLC]+)/i);
      if (!m) return;
      if (/^section/i.test(m[1]) && chapter) {
        section = push({ id: `${chapter.id}.sct_${m[2]}`, parentId: chapter.id, kind: "section", number: m[2], label: `Section ${m[2]}`, title: "", text: "" });
        awaitingTitleFor = section;
      } else {
        chapter = push({ id: `${regId}:cpt_${m[2]}`, parentId: null, kind: "chapter", number: m[2], label: `Chapter ${m[2]}`, title: "", text: "" });
        section = null;
        awaitingTitleFor = chapter;
      }
      return;
    }
    if (/oj-ti-section-2/.test(cls)) {
      if (awaitingTitleFor && !awaitingTitleFor.title) awaitingTitleFor.title = sentenceCase(text);
      awaitingTitleFor = null;
      return;
    }
    if (/oj-ti-art/.test(cls)) {
      started = true;
      const m = text.match(/^Article\s+(\d+[a-z]?)/i);
      if (!m) return;
      const parent = section ?? chapter;
      current = push({ id: `${regId}:art_${m[1]}`, parentId: parent?.id ?? null, kind: "article", number: m[1], label: `Article ${m[1]}`, title: "", text: "" });
      awaitingTitleFor = current;
      pendingEnum = "";
      return;
    }
    if (/oj-sti-art/.test(cls)) {
      if (awaitingTitleFor && !awaitingTitleFor.title) awaitingTitleFor.title = text;
      awaitingTitleFor = null;
      return;
    }
    if (/oj-doc-ti/.test(cls)) {
      const m = text.match(/^ANNEX\s*([IVXLC]+)?$/i);
      if (m && started) {
        const num = m[1] ?? "I";
        chapter = null; section = null;
        current = push({ id: `${regId}:anx_${num}`, parentId: null, kind: "annex", number: num, label: `Annex ${num}`, title: "", text: "" });
        awaitingTitleFor = current;
        pendingEnum = "";
        return;
      }
      if (awaitingTitleFor && awaitingTitleFor.kind === "annex" && !awaitingTitleFor.title) {
        awaitingTitleFor.title = sentenceCase(text);
        awaitingTitleFor = null;
        return;
      }
      if (!current) return;
    }
    if (/oj-final|oj-signatory/.test(cls)) { current = null; return; }
    if (!current) return;

    awaitingTitleFor = null;
    // "(a)" or "1." alone in a table cell belongs to the text that follows
    if (/^(\([a-z0-9]{1,5}\)|\d{1,3}\.|[—–-])$/i.test(text)) { pendingEnum = text; return; }
    const line = pendingEnum ? `${pendingEnum} ${text}` : text;
    pendingEnum = "";
    current.text += (current.text ? "\n" : "") + line;
  });

  for (const n of nodes) {
    n.title = n.title.replace(/[`´]+$/, "").trim();
    if (n.kind === "annex" && !n.title) {
      // older OJ layout: the annex title is the first line of its body
      const [first, ...rest] = n.text.split("\n");
      if (first && first.length < 160) { n.title = sentenceCase(first); n.text = rest.join("\n"); }
    }
    // closing formula of the enacting terms is not part of the last article
    const end = n.text.search(/\nThis Regulation shall be binding in its entirety/);
    if (n.kind === "article" && end > 0) n.text = n.text.slice(0, end);
  }
  return nodes;
}

async function main() {
  const fetchFirst = process.argv.includes("--fetch");
  for (const src of SOURCES) {
    const htmlPath = join(DATA, `source-${src.id}.html`);
    if (fetchFirst || !existsSync(htmlPath)) {
      console.log(`Downloading ${src.sourceUrl}`);
      const res = await fetch(src.sourceUrl, { headers: { "User-Agent": "Mozilla/5.0 (compatible; regulation-ingest/0.1)" } });
      if (!res.ok) throw new Error(`EUR-Lex returned ${res.status} for ${src.id}. Save the page by hand to ${htmlPath}.`);
      writeFileSync(htmlPath, await res.text());
    }
    const nodes = parse(src.id, readFileSync(htmlPath, "utf8"));
    const count = (k: string) => nodes.filter((n) => n.kind === k).length;
    const empty = nodes.filter((n) => (n.kind === "article" || n.kind === "annex") && n.text.length < 20);
    console.log(`${src.shortTitle}: ${count("chapter")} chapters, ${count("section")} sections, ${count("article")} articles, ${count("annex")} annexes` +
      (empty.length ? `, ${empty.length} with no text: ${empty.map((n) => n.label).join(", ")}` : ""));
    writeFileSync(join(DATA, `${src.id}.json`), JSON.stringify({ ...src, nodes }, null, 1));
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
