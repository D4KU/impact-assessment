/**
 * The definition of "done" for this repository.
 *
 *   pnpm check         typecheck, unit tests, leak check, smoke test      (the smoke test needs Docker)
 *   pnpm check:fast    the same without the smoke test: seconds, for use after every small change
 *
 * Stops at the first failing stage and ends with a summary, so the last lines say what to look at.
 */
import { spawnSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const fast = process.argv.includes("--fast");

const stages = [
  ["typecheck", "pnpm typecheck"],
  ["unit tests", "pnpm test"],
  ["leak check", "pnpm eval:leakcheck"],
  ...(fast ? [] : [["smoke test", "pnpm smoke"]]),
];

const results = [];
for (const [name, command] of stages) {
  console.log(`\n==================== ${name}: ${command}`);
  const t = Date.now();
  const ok = spawnSync(command, { cwd: root, stdio: "inherit", shell: true }).status === 0;
  results.push({ name, ok, seconds: ((Date.now() - t) / 1000).toFixed(1) });
  if (!ok) break;
}

console.log("\n==================== summary");
for (const [name] of stages) {
  const r = results.find((x) => x.name === name);
  console.log(`${r ? (r.ok ? "PASS" : "FAIL") : "skip"}  ${name.padEnd(12)} ${r ? `${r.seconds} s` : "not run"}`);
}
if (fast) console.log("      (smoke test left out: pnpm check runs it)");

const passed = results.length === stages.length && results.every((r) => r.ok);
console.log(passed ? "\nAll checks passed." : "\nChecks FAILED.");
process.exit(passed ? 0 : 1);
