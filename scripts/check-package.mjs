#!/usr/bin/env node
import { spawnSync } from "node:child_process";

process.noDeprecation = true;

const isWindows = process.platform === "win32";
const npm = isWindows ? "npm.cmd" : "npm";

function run(args) {
  const result = spawnSync(npm, args, {
    cwd: process.cwd(),
    encoding: "utf8",
    shell: isWindows,
    timeout: 120_000,
    env: {
      ...process.env,
      NODE_OPTIONS: [process.env.NODE_OPTIONS, "--no-deprecation"].filter(Boolean).join(" "),
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || "npm command failed\n");
    process.exit(result.status ?? 1);
  }
  return result.stdout;
}

const output = run(["pack", "--dry-run", "--json"]);
let parsed;
try {
  parsed = JSON.parse(output);
} catch {
  // Some npm versions write notices before the JSON payload.
  const start = output.indexOf("[");
  const end = output.lastIndexOf("]");
  parsed = JSON.parse(output.slice(start, end + 1));
}

const packs = Array.isArray(parsed)
  ? parsed
  : Array.isArray(parsed?.files)
    ? [parsed]
    : Object.values(parsed ?? {});
const files = packs.flatMap((pack) =>
  (pack.files ?? []).map((file) => String(file.path).replace(/\\/g, "/")),
);

const allowed = (path) =>
  path === "package.json" ||
  path === "README.md" ||
  path === "LICENSE" ||
  path === "LICENSE.md" ||
  path === "NOTICE" ||
  path.startsWith("dist/");

const forbiddenPatterns = [
  /(^|\/)(?:tests?|fixtures?|examples?|src|scripts|node_modules)\//i,
  /(^|\/)\.env(?:\.|$)/i,
  /(^|\/)\.npmrc$/i,
  /\.(?:sqlite|sqlite3|db|log|tgz)$/i,
  /(^|\/)package-lock\.json$/i,
  /(^|\/)tsconfig\.json$/i,
];

const unexpected = files.filter(
  (path) => !allowed(path) || forbiddenPatterns.some((pattern) => pattern.test(path)),
);
if (unexpected.length > 0) {
  process.stderr.write("Forbidden or unexpected files in the npm package:\n");
  for (const path of unexpected) process.stderr.write(`  ${path}\n`);
  process.exit(1);
}
if (files.length === 0) {
  process.stderr.write("The npm package is empty.\n");
  process.exit(1);
}

process.stdout.write(`Package contents check passed (${files.length} files):\n`);
for (const path of files) process.stdout.write(`  ${path}\n`);
