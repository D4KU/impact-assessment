/**
 * One-command setup for development on the host: only Postgres runs in Docker, API and web run with hot reload.
 *
 *   pnpm setup:dev                 install, start Postgres, push schema, seed regulations, build the demo state
 *   pnpm setup:dev --no-demo       same, without demo:prepare (faster; the organisation stays empty)
 *   pnpm db:reset                  wipe the database first (docker compose down -v), then the same as setup:dev
 *
 * Afterwards: pnpm dev  (UI http://localhost:5173, API http://localhost:3001)
 * Works the same in PowerShell, cmd and Unix shells.
 */
import { copyFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);

function run(cmd, { optional = false } = {}) {
  console.log(`\n> ${cmd}`);
  const r = spawnSync(cmd, { cwd: root, stdio: "inherit", shell: true });
  if (r.status !== 0 && !optional) {
    console.error(`\nFailed (exit ${r.status}): ${cmd}`);
    process.exit(r.status ?? 1);
  }
}

const envFile = join(root, ".env");
if (!existsSync(envFile)) {
  copyFileSync(join(root, ".env.example"), envFile);
  console.log("Created .env from .env.example");
}

// The full Docker stack would hold ports 3001 and 8088 and use the same database; stop it so the host API can start.
run("docker compose stop api web", { optional: true });
if (args.includes("--reset")) run("docker compose down -v");

run("pnpm install");
run("docker compose up -d --wait postgres"); // returns once the healthcheck passes, so the next step cannot race the database
run("pnpm db:push");
run("pnpm db:seed");
if (!args.includes("--no-demo")) run("pnpm demo:prepare");

console.log("\nReady. Start the app with: pnpm dev");
