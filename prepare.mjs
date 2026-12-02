// desktop/prepare.mjs — run after `next build` (output: "standalone").
// Copies the two pieces Next does NOT move into .next/standalone:
// the client chunks (.next/static) and the public/ folder (sw.js, icons…).
// Without this the packaged app loads with no JS/CSS.
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const sa = join(root, ".next", "standalone");

if (!existsSync(join(sa, "server.js"))) {
  console.error("No .next/standalone/server.js — run `next build` first.");
  process.exit(1);
}
mkdirSync(join(sa, ".next"), { recursive: true });
cpSync(join(root, ".next", "static"), join(sa, ".next", "static"), {
  recursive: true,
});
cpSync(join(root, "public"), join(sa, "public"), { recursive: true });
console.log("standalone bundle ready:", sa);
