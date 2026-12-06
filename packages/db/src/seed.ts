/**
 * Loads the parsed regulations from data/regulations/*.json.
 * Idempotent: regulations are replaced, organisation and assessment data are left alone.
 */
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { prisma } from "./index";

const DATA = process.env.DATA_DIR ?? join(dirname(fileURLToPath(import.meta.url)), "../../../data");

async function main() {
  const dir = join(DATA, "regulations");
  const files = readdirSync(dir).filter((f) => f.endsWith(".json"));
  for (const file of files) {
    const reg = JSON.parse(readFileSync(join(dir, file), "utf8"));
    const existing = await prisma.regNode.count({ where: { regulationId: reg.id } });
    if (existing === reg.nodes.length) {
      console.log(`${reg.shortTitle}: already loaded (${existing} nodes)`);
      continue;
    }
    await prisma.regulation.deleteMany({ where: { id: reg.id } });
    await prisma.regulation.create({
      data: { id: reg.id, title: reg.title, shortTitle: reg.shortTitle, celex: reg.celex, sourceUrl: reg.sourceUrl, order: reg.order },
    });
    await prisma.regNode.createMany({ data: reg.nodes.map((n: any) => ({ ...n, regulationId: reg.id })) });
    console.log(`${reg.shortTitle}: loaded ${reg.nodes.length} nodes`);
  }
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
