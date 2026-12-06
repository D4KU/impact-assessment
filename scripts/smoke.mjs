/**
 * End-to-end smoke test on the mock provider, against a throwaway database.
 *
 *   pnpm smoke             run the whole pipeline and compare the verdicts with scripts/smoke-baseline.json
 *   pnpm smoke --update    run it and record the verdicts as the new baseline (do this when a change is intended)
 *
 * What it does: starts the Postgres container if needed, drops and recreates a separate database ("hlia_check", on
 * the same server as your dev database, which it never touches), pushes the schema, seeds the regulations, runs
 * `pnpm demo:prepare` (company, documents, scope, regulation facts, article run over every article) with the mock
 * provider and no artificial latency, and lets apps/api/src/smoke-assert.ts check the outcome.
 * The database is left in place afterwards so that a failure can be looked at; the next run replaces it.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const update = process.argv.includes("--update");
const DB = "hlia_check";
const started = Date.now();

function fail(message) {
  console.error(`\nSMOKE TEST FAILED: ${message}`);
  process.exit(1);
}

function readEnvFile(file) {
  if (!existsSync(file)) return {};
  const out = {};
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (m && !line.trim().startsWith("#")) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
  return out;
}

// the credentials of the dev database, with another database name
const baseUrl = process.env.DATABASE_URL ?? readEnvFile(join(root, ".env")).DATABASE_URL ?? readEnvFile(join(root, ".env.example")).DATABASE_URL;
if (!baseUrl) fail("DATABASE_URL is not set and neither .env nor .env.example has one. Run `pnpm setup:dev` first.");
const url = new URL(baseUrl);
const dbUser = decodeURIComponent(url.username) || "postgres";
url.pathname = `/${DB}`;
const checkUrl = url.toString();

const childEnv = {
  ...process.env,
  DATABASE_URL: checkUrl,
  LLM_PROVIDER: "mock", // deterministic, whatever .env says
  MOCK_LATENCY_MS: "0",
  SMOKE_UPDATE: update ? "1" : "",
};

function step(title) { console.log(`\n=== ${title}`); }

/** A program without a shell (docker). */
function exec(program, args) {
  console.log(`> ${program} ${args.join(" ")}`);
  const r = spawnSync(program, args, { cwd: root, stdio: "inherit", env: childEnv });
  if (r.error) fail(`could not start ${program}: ${r.error.message}`);
  if (r.status !== 0) fail(`${program} ${args.slice(0, 3).join(" ")} exited with ${r.status}`);
}

/** A pnpm command line, through the shell so that pnpm.cmd works on Windows. */
function pnpm(line) {
  console.log(`> pnpm ${line}`);
  const r = spawnSync(`pnpm ${line}`, { cwd: root, stdio: "inherit", env: childEnv, shell: true });
  if (r.status !== 0) fail(`pnpm ${line} exited with ${r.status}`);
}

const psql = (sql) => exec("docker", ["compose", "exec", "-T", "postgres", "psql", "-U", dbUser, "-d", "postgres", "-v", "ON_ERROR_STOP=1", "-c", sql]);

step("Postgres");
exec("docker", ["compose", "up", "-d", "--wait", "postgres"]);

step(`Throwaway database ${DB}`);
psql(`DROP DATABASE IF EXISTS ${DB} WITH (FORCE)`);
psql(`CREATE DATABASE ${DB}`);
pnpm("db:push");
pnpm("db:seed");

step("demo:prepare on the mock provider");
pnpm("demo:prepare");

step("Assertions");
pnpm("--filter api run smoke:assert");

const seconds = Math.round((Date.now() - started) / 1000);
console.log(update ? `\nBaseline updated in ${seconds} s. Review and commit scripts/smoke-baseline.json.` : `\nSmoke test passed in ${seconds} s.`);
