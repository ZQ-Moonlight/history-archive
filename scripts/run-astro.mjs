import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = path.resolve(fileURLToPath(new URL("../", import.meta.url)));
const candidates = [
  path.join(projectRoot, "node_modules", "astro", "bin", "astro.mjs"),
  path.join(projectRoot, "..", "node_modules", "astro", "bin", "astro.mjs"),
];

const astroBin = candidates.find((candidate) => existsSync(candidate));

if (!astroBin) {
  console.error("Astro is not installed. Run `npm install` in this repository first.");
  process.exit(1);
}

const child = spawn(process.execPath, [astroBin, ...process.argv.slice(2)], {
  cwd: projectRoot,
  env: process.env,
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  process.exit(code ?? 0);
});
