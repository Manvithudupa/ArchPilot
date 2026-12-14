import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { performance } from "node:perf_hooks";
import { runAnalyze } from "../src/commands/analyze.js";
import { runContext } from "../src/commands/context.js";
import { runInit } from "../src/commands/init.js";
import { runReadiness } from "../src/commands/readiness.js";
import { archpilotPaths } from "../src/config/config.js";
import { openIndex } from "../src/indexer/openIndex.js";
import { writeRepoFiles } from "../tests/helpers/repo.js";

interface Size {
  name: "small" | "medium" | "large";
  count: number;
}

interface Result {
  size: string;
  files: number;
  initMs: number;
  firstAnalyzeMs: number;
  incrementalAnalyzeMs: number;
  contextMs: number;
  readinessMs: number;
  filesReused: number;
  backend: string;
  rssAfterContextMb: number;
  peakRssMb: number;
}

const sizes: Size[] = [
  { name: "small", count: 20 },
  { name: "medium", count: 200 },
  { name: "large", count: 1200 },
];

function buildRepo(count: number): Record<string, string> {
  const files: Record<string, string> = {
    "package.json": JSON.stringify({
      name: `bench-${count}`,
      private: true,
      scripts: { test: "vitest run" },
      devDependencies: { vitest: "^2.0.0" },
    }),
  };
  for (let index = 1; index <= count; index += 1) {
    files[`src/services/item-${index}-service.ts`] = [
      `import { helper } from "../lib/helper-${index}";`,
      `export async function item${index}Service() {`,
      `  return helper(${index});`,
      "}",
      "",
    ].join("\n");
    files[`src/routes/item-${index}.ts`] = [
      `import { item${index}Service } from "../services/item-${index}-service";`,
      `export const item${index}Route = () => item${index}Service();`,
      "",
    ].join("\n");
    files[`src/lib/helper-${index}.ts`] =
      `export function helper(value: number) { return value; }\n`;
    files[`tests/item-${index}-service.test.ts`] = [
      `import { item${index}Service } from "../src/services/item-${index}-service";`,
      `export const testValue${index} = item${index}Service;`,
      "",
    ].join("\n");
  }
  return files;
}

function silent<T>(fn: () => T): T {
  const original = process.stdout.write.bind(process.stdout);
  process.stdout.write = (() => true) as typeof process.stdout.write;
  try {
    return fn();
  } finally {
    process.stdout.write = original;
  }
}

function measure<T>(fn: () => T): { value: T; ms: number } {
  const start = performance.now();
  const value = silent(fn);
  return { value, ms: performance.now() - start };
}

function runSize(size: Size): Result {
  const root = mkdtempSync(join(tmpdir(), `archpilot-bench-${size.name}-`));
  try {
    writeRepoFiles(root, buildRepo(size.count));
    const init = measure(() => runInit({ cwd: root, json: true, color: false }));
    const first = measure(() => runAnalyze({ cwd: root, json: true, color: false, full: true }));
    const incremental = measure(() => runAnalyze({ cwd: root, json: true, color: false }));
    const context = measure(() =>
      runContext({
        cwd: root,
        task: "Refactor item 7 service",
        json: true,
        color: false,
        maxFiles: "12",
      }),
    );
    const readiness = measure(() =>
      runReadiness({
        cwd: root,
        task: "Refactor item 7 service",
        json: true,
        color: false,
        maxFiles: "12",
      }),
    );
    const index = openIndex(archpilotPaths(root).database);
    const backend = index.backend;
    index.close();
    const rss = process.memoryUsage().rss / (1024 * 1024);
    return {
      size: size.name,
      files: first.value.counts.indexed,
      initMs: Math.round(init.ms),
      firstAnalyzeMs: Math.round(first.ms),
      incrementalAnalyzeMs: Math.round(incremental.ms),
      contextMs: Math.round(context.ms),
      readinessMs: Math.round(readiness.ms),
      filesReused: incremental.value.counts.reused,
      backend,
      rssAfterContextMb: Math.round(rss),
      peakRssMb: Math.round(process.resourceUsage().maxRSS / 1024),
    };
  } finally {
    rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

function main(): void {
  const results = sizes.map(runSize);
  const report = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    node: process.version,
    platform: `${process.platform}-${process.arch}`,
    note: "Wall-clock times from one local run. They are not a speed guarantee.",
    results,
  };
  const directory = join(process.cwd(), "benchmarks", "results");
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, "latest.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  const lines = [
    "ArchPilot performance",
    "",
    `Node ${report.node} on ${report.platform}`,
    "",
    "Size    Files  Init   Analyze  Incremental  Context  Readiness  Reused  Backend",
    "------ ------ ------ -------- ------------ -------- ---------- ------  -------",
    ...results.map(
      (result) =>
        `${result.size.padEnd(6)} ${String(result.files).padStart(6)} ${String(result.initMs).padStart(5)}ms ${String(result.firstAnalyzeMs).padStart(7)}ms ${String(result.incrementalAnalyzeMs).padStart(11)}ms ${String(result.contextMs).padStart(7)}ms ${String(result.readinessMs).padStart(9)}ms ${String(result.filesReused).padStart(6)}  ${result.backend}`,
    ),
    "",
    `Peak RSS: ${Math.max(...results.map((result) => result.peakRssMb))} MB`,
    "",
    "These are local measurements, not a promise of speed on other machines.",
  ];
  writeFileSync(join(directory, "latest.md"), `${lines.join("\n")}\n`, "utf8");
  process.stdout.write(`${lines.join("\n")}\n`);
}

main();
