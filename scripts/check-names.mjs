#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const ROOT = process.cwd();
const SKIP_DIRECTORIES = new Set([
  ".git",
  ".freebuff",
  ".archpilot",
  "node_modules",
  "dist",
  "coverage",
]);
const TEXT_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".mts",
  ".cts",
  ".js",
  ".mjs",
  ".cjs",
  ".json",
  ".md",
  ".yml",
  ".yaml",
  ".toml",
  ".txt",
  "",
]);
const ROOT_FILES = [
  ".gitignore",
  "README.md",
  "RELEASE.md",
  "package.json",
  "package-lock.json",
  "tsconfig.json",
  "tsup.config.ts",
  "eslint.config.js",
  ".prettierrc.json",
];
// The legacy directory name exists in these files only to detect and explain
// old user data. Every other occurrence is a naming defect.
const MIGRATION_FILES = new Set([
  "src/config/config.ts",
  "tests/unit/naming.test.ts",
  "tests/integration/demo.test.ts",
  "scripts/check-names.mjs",
  "scripts/verify-package.mjs",
]);
// Build the forbidden token from parts so this file does not flag itself.
const FORBIDDEN = new RegExp(`arch${"ipilot"}`, "i");

function collectFiles(directory) {
  const files = [];
  let entries;
  try {
    entries = readdirSync(directory, { withFileTypes: true });
  } catch {
    return files;
  }
  for (const entry of entries) {
    if (entry.isSymbolicLink()) continue;
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRECTORIES.has(entry.name)) continue;
      files.push(...collectFiles(path));
      continue;
    }
    if (!entry.isFile()) continue;
    const extension = entry.name.includes(".") ? entry.name.slice(entry.name.lastIndexOf(".")) : "";
    if (!TEXT_EXTENSIONS.has(extension)) continue;
    files.push(path);
  }
  return files;
}

const files = [
  ...ROOT_FILES.map((name) => join(ROOT, name)).filter((path) => {
    try {
      return statSync(path).isFile();
    } catch {
      return false;
    }
  }),
  ...collectFiles(join(ROOT, "src")),
  ...collectFiles(join(ROOT, "tests")),
  ...collectFiles(join(ROOT, "scripts")),
  ...collectFiles(join(ROOT, ".github")),
  ...collectFiles(join(ROOT, "examples")),
];

const problems = [];
for (const path of files) {
  const relPath = relative(ROOT, path).replace(/\\/g, "/");
  if (MIGRATION_FILES.has(relPath)) continue;
  let content;
  try {
    content = readFileSync(path, "utf8");
  } catch {
    continue;
  }
  const lines = content.split(/\r?\n/);
  lines.forEach((line, index) => {
    if (FORBIDDEN.test(line)) {
      problems.push(`${relPath}:${index + 1}: ${line.trim().slice(0, 180)}`);
    }
  });
}

if (problems.length > 0) {
  process.stderr.write("Forbidden old product-name spelling found:\n");
  for (const problem of problems) process.stderr.write(`  ${problem}\n`);
  process.stderr.write(
    "Use `.archpilot`, `archpilot`, and `ArchPilot`. Legacy references are allowed only in the migration detector.\n",
  );
  process.exit(1);
}

process.stdout.write(`Naming check passed: ${files.length} files scanned, no old spelling.\n`);
