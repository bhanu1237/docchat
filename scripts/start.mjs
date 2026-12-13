// `npm start`: database, backend and frontend in one terminal, for local development.
import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const windows = process.platform === "win32";

function fail(message) {
  console.error(`\n${message}`);
  process.exit(1);
}

function step(label, command, failure) {
  console.log(`\n> ${label}`);
  // shell: npm is npm.cmd on Windows, which can't be spawned directly. Commands are fixed strings.
  if (spawnSync(command, { stdio: "inherit", shell: true }).status !== 0) fail(failure);
}

// Only checks that the file exists; the backend loads it itself.
if (!existsSync(".env")) fail("No .env file. Copy .env.example to .env and fill in GEMINI_API_KEY and JWT_SECRET.");
if (!existsSync("node_modules")) step("Installing packages", "npm install", "npm install failed (see above).");
step(
  "Starting the database",
  "docker compose up -d --wait db",
  "Could not start the database. Is Docker Desktop running?",
);

console.log("\n> Starting backend and frontend. Open http://localhost:3000. Press Ctrl+C to stop.\n");
let stopping = false;
const children = ["npm run dev:backend", "npm run dev:frontend"].map((command) =>
  // Outside Windows each server gets its own process group, so its whole tree can be stopped.
  spawn(command, { stdio: "inherit", shell: true, detached: !windows }),
);

function stop(code) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (windows) spawnSync("taskkill", ["/pid", String(child.pid), "/t", "/f"], { stdio: "ignore" });
    else {
      try {
        process.kill(-child.pid, "SIGTERM");
      } catch {
        // already gone
      }
    }
  }
  process.exitCode = code;
}

// If one server dies, stop the other rather than leave a half-running app.
for (const child of children) child.on("exit", (code) => stop(code ?? 1));
process.on("SIGINT", () => stop(0));
process.on("SIGTERM", () => stop(0));
