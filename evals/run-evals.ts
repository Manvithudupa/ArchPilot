import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

interface TaskDefinition {
  id: string;
  task: string;
  fixture: string;
  expected: string;
}

interface ExpectedContract {
  expectedAction: string;
  expectedDomain: string | null;
  expectedReadFirst: string[];
  acceptableAdditional: string[];
  forbiddenStrong: string[];
  expectedTests: string[];
  expectedRisks: string[];
  confidenceRange: string[];
  maxFiles: number;
}

interface FileResult {
  path: string;
  confidence: string;
  score: number;
}

interface ContextJson {
  relevantFiles?: FileResult[];
  readFirstFiles?: FileResult[];
  reviewFiles?: FileResult[];
  possibleFiles?: FileResult[];
  interpretation?: { action: string };
  likelyDomain?: { id: string } | null;
  relatedTests?: string[];
  riskAreas?: string[];
  maxFiles?: number;
}

interface TaskResult {
  id: string;
  task: string;
  precisionAt3: number;
  precisionAt5: number;
  recall: number;
  unrelatedFileRate: number;
  highConfidenceFalsePositiveRate: number;
  interpretationAccuracy: number;
  domainAccuracy: number;
  testAssociationAccuracy: number;
  riskAreaAccuracy: number;
  budgetRespected: number;
  unrelatedTaskSafe: number;
  readFirst: string[];
  review: string[];
  domain: string | null;
  action: string | null;
}

interface EvalReport {
  schemaVersion: 1;
  generatedAt: string;
  cli: string;
  tasks: TaskResult[];
  overall: Record<string, number>;
}

const root = process.cwd();
const args = process.argv.slice(2);
const cliArg = optionValue("--cli") ?? join(root, "dist", "cli.js");
const cli = resolve(root, cliArg);
const writeBaseline = args.includes("--baseline");
const jsonOnly = args.includes("--json");

function optionValue(name: string): string | undefined {
  const index = args.indexOf(name);
  return index >= 0 ? args[index + 1] : undefined;
}

function runCli(cwd: string, cliArgs: string[]): string {
  const isTypeScript = cli.endsWith(".ts");
  const command = process.execPath;
  const commandArgs = isTypeScript
    ? [join(root, "node_modules", "tsx", "dist", "cli.mjs"), cli, ...cliArgs]
    : [cli, ...cliArgs];
  const result = spawnSync(command, commandArgs, {
    cwd,
    encoding: "utf8",
    timeout: 120_000,
    env: { ...process.env, NO_COLOR: "1" },
  });
  if (result.status !== 0) {
    throw new Error(
      `CLI failed (${result.status}) for ${cliArgs.join(" ")}:\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result.stdout;
}

function parseJson<T>(text: string): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    const start = text.indexOf("{");
    const end = text.lastIndexOf("}");
    if (start < 0 || end < start) throw new Error(`No JSON found in output:\n${text}`);
    return JSON.parse(text.slice(start, end + 1)) as T;
  }
}

function ratio(numerator: number, denominator: number, emptyValue = 0): number {
  return denominator === 0 ? emptyValue : numerator / denominator;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function evaluateTask(definition: TaskDefinition): TaskResult {
  const expected = JSON.parse(
    readFileSync(join(root, definition.expected), "utf8"),
  ) as ExpectedContract;
  const temp = mkdtempSync(join(tmpdir(), "archpilot-eval-"));
  try {
    cpSync(join(root, definition.fixture), temp, { recursive: true });
    runCli(temp, ["init", "--json"]);
    runCli(temp, ["analyze", "--json"]);
    const context = parseJson<ContextJson>(
      runCli(temp, [
        "context",
        definition.task,
        "--json",
        "--max-files",
        String(expected.maxFiles),
      ]),
    );
    const readFirst = context.readFirstFiles ?? context.relevantFiles ?? [];
    const review = context.reviewFiles ?? context.possibleFiles ?? [];
    const relevant = new Set([...expected.expectedReadFirst, ...expected.acceptableAdditional]);
    const top3 = readFirst.slice(0, 3);
    const top5 = readFirst.slice(0, 5);
    const expectedFound = expected.expectedReadFirst.filter((path) =>
      readFirst.some((entry) => entry.path === path),
    );
    const high = readFirst.filter((entry) => entry.confidence === "high");
    const highFalse = high.filter((entry) => !relevant.has(entry.path));
    const forbidden = readFirst.filter((entry) => expected.forbiddenStrong.includes(entry.path));
    const action = context.interpretation?.action ?? null;
    const domain = context.likelyDomain?.id ?? null;
    const tests = context.relatedTests ?? [];
    const risks = context.riskAreas ?? [];
    const expectedTestsFound = expected.expectedTests.filter((path) => tests.includes(path));
    const expectedRisksFound = expected.expectedRisks.filter((risk) => risks.includes(risk));
    const actionOk = action === expected.expectedAction;
    const domainOk =
      expected.expectedDomain === null ? domain === null : domain === expected.expectedDomain;
    const unrelatedTask = expected.expectedReadFirst.length === 0;

    return {
      id: definition.id,
      task: definition.task,
      precisionAt3: round(
        ratio(
          top3.filter((entry) => relevant.has(entry.path)).length,
          top3.length,
          expected.expectedReadFirst.length === 0 ? 1 : 0,
        ),
      ),
      precisionAt5: round(
        ratio(
          top5.filter((entry) => relevant.has(entry.path)).length,
          top5.length,
          expected.expectedReadFirst.length === 0 ? 1 : 0,
        ),
      ),
      recall: round(
        ratio(
          expectedFound.length,
          expected.expectedReadFirst.length,
          expected.expectedReadFirst.length === 0 ? 1 : 0,
        ),
      ),
      unrelatedFileRate: round(ratio(forbidden.length, readFirst.length, 0)),
      highConfidenceFalsePositiveRate: round(ratio(highFalse.length, high.length, 0)),
      interpretationAccuracy: actionOk && domainOk ? 1 : 0,
      domainAccuracy: domainOk ? 1 : 0,
      testAssociationAccuracy: round(
        ratio(
          expectedTestsFound.length,
          expected.expectedTests.length,
          expected.expectedTests.length === 0 ? 1 : 0,
        ),
      ),
      riskAreaAccuracy: round(
        ratio(
          expectedRisksFound.length,
          expected.expectedRisks.length,
          expected.expectedRisks.length === 0 ? 1 : 0,
        ),
      ),
      budgetRespected: readFirst.length <= expected.maxFiles ? 1 : 0,
      unrelatedTaskSafe: unrelatedTask ? (readFirst.length === 0 && high.length === 0 ? 1 : 0) : 1,
      readFirst: readFirst.map((entry) => entry.path),
      review: review.map((entry) => entry.path),
      domain,
      action,
    };
  } finally {
    rmSync(temp, { recursive: true, force: true, maxRetries: 3 });
  }
}

function overallFor(tasks: TaskResult[]): Record<string, number> {
  const keys = [
    "precisionAt3",
    "precisionAt5",
    "recall",
    "unrelatedFileRate",
    "highConfidenceFalsePositiveRate",
    "interpretationAccuracy",
    "domainAccuracy",
    "testAssociationAccuracy",
    "riskAreaAccuracy",
    "budgetRespected",
    "unrelatedTaskSafe",
  ] as const;
  const overall: Record<string, number> = {};
  for (const key of keys) {
    overall[key] = round(tasks.reduce((sum, task) => sum + task[key], 0) / tasks.length);
  }
  return overall;
}

function format(value: number): string {
  return value.toFixed(3);
}

function humanReport(report: EvalReport, baseline: EvalReport | null): string {
  const lines = [
    "ArchPilot evaluation",
    "",
    `CLI: ${report.cli}`,
    "",
    "Task                     P@3    P@5    Recall Unrel. HighFP Interp Tests Risks",
    "----------------------- ------ ------ ------ ------ ------ ------ ----- -----",
  ];
  for (const task of report.tasks) {
    lines.push(
      `${task.id.padEnd(23)} ${format(task.precisionAt3)}  ${format(task.precisionAt5)}  ${format(task.recall)}  ${format(task.unrelatedFileRate)}  ${format(task.highConfidenceFalsePositiveRate)}  ${format(task.interpretationAccuracy)}  ${format(task.testAssociationAccuracy)}  ${format(task.riskAreaAccuracy)}`,
    );
  }
  lines.push(
    "",
    `Overall: P@3 ${format(report.overall.precisionAt3)} | P@5 ${format(report.overall.precisionAt5)} | recall ${format(report.overall.recall)} | unrelated ${format(report.overall.unrelatedFileRate)} | high-confidence false positives ${format(report.overall.highConfidenceFalsePositiveRate)} | interpretation ${format(report.overall.interpretationAccuracy)} | tests ${format(report.overall.testAssociationAccuracy)} | risks ${format(report.overall.riskAreaAccuracy)}`,
  );
  if (baseline) {
    lines.push(
      "",
      `Baseline: P@3 ${format(baseline.overall.precisionAt3)} | P@5 ${format(baseline.overall.precisionAt5)} | recall ${format(baseline.overall.recall)} | high-confidence false positives ${format(baseline.overall.highConfidenceFalsePositiveRate)}`,
      `Change: P@3 ${format(report.overall.precisionAt3 - baseline.overall.precisionAt3)} | P@5 ${format(report.overall.precisionAt5 - baseline.overall.precisionAt5)} | recall ${format(report.overall.recall - baseline.overall.recall)} | high-confidence false positives ${format(report.overall.highConfidenceFalsePositiveRate - baseline.overall.highConfidenceFalsePositiveRate)}`,
    );
  }
  lines.push(
    "",
    "Metrics are deterministic for the checked-in fixture. They are not user results.",
  );
  return lines.join("\n");
}

function main(): void {
  if (!existsSync(cli)) {
    throw new Error(`CLI not found: ${cli}. Run npm run build first.`);
  }
  const definitions = JSON.parse(
    readFileSync(join(root, "evals", "tasks.json"), "utf8"),
  ) as TaskDefinition[];
  const tasks = definitions.map(evaluateTask);
  const report: EvalReport = {
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    cli: cliArg,
    tasks,
    overall: overallFor(tasks),
  };
  const baselinePath = join(root, "evals", "baseline.json");
  const baseline = existsSync(baselinePath)
    ? (JSON.parse(readFileSync(baselinePath, "utf8")) as EvalReport)
    : null;
  const resultsDir = join(root, "evals", "results");
  mkdirSync(resultsDir, { recursive: true });
  writeFileSync(join(resultsDir, "latest.json"), `${JSON.stringify(report, null, 2)}\n`, "utf8");
  const human = humanReport(report, baseline);
  writeFileSync(join(resultsDir, "latest.md"), `${human}\n`, "utf8");
  if (writeBaseline) {
    writeFileSync(baselinePath, `${JSON.stringify(report, null, 2)}\n`, "utf8");
  }
  if (jsonOnly) {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    process.stdout.write(`${human}\n`);
    if (writeBaseline) process.stdout.write(`\nBaseline written to evals/baseline.json\n`);
  }
}

main();
