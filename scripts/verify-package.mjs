#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.noDeprecation = true;

const isWindows = process.platform === "win32";
const npm = isWindows ? "npm.cmd" : "npm";
const root = process.cwd();

function run(command, args, cwd, timeout = 300_000, useShell = isWindows) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    shell: useShell,
    timeout,
    env: {
      ...process.env,
      NO_COLOR: "1",
      NODE_OPTIONS: [process.env.NODE_OPTIONS, "--no-deprecation"].filter(Boolean).join(" "),
    },
  });
  if (result.error) throw result.error;
  return result;
}

function mustRun(command, args, cwd, timeout, useShell = isWindows) {
  const result = run(command, args, cwd, timeout, useShell);
  if (result.status !== 0) {
    throw new Error(
      `${command} ${args.join(" ")} failed with code ${result.status}\n${result.stdout}\n${result.stderr}`,
    );
  }
  return result.stdout;
}

const workspace = mkdtempSync(join(tmpdir(), "archpilot-package-test-"));
const packDir = join(workspace, "packs");
const project = join(workspace, "project");
mkdirSync(packDir, { recursive: true });
mkdirSync(project, { recursive: true });

try {
  mustRun(npm, ["run", "build"], root);
  const packOutput = mustRun(npm, ["pack", "--json", "--pack-destination", packDir], root);
  const jsonStart = packOutput.search(/[[{]/);
  const jsonEnd = Math.max(packOutput.lastIndexOf("}"), packOutput.lastIndexOf("]"));
  if (jsonStart < 0 || jsonEnd < jsonStart) {
    throw new Error(`npm pack did not return JSON:\n${packOutput}`);
  }
  const rawPack = JSON.parse(packOutput.slice(jsonStart, jsonEnd + 1));
  const pack = Array.isArray(rawPack)
    ? rawPack[0]
    : Array.isArray(rawPack?.files)
      ? rawPack
      : Object.values(rawPack)[0];
  if (!pack?.filename) throw new Error("npm pack did not return a tarball name.");
  const tarball = join(packDir, pack.filename);

  const allowed = (path) =>
    path === "package.json" ||
    path === "README.md" ||
    path === "LICENSE" ||
    path.startsWith("dist/");
  const badFiles = (pack.files ?? [])
    .map((file) => String(file.path).replace(/\\/g, "/"))
    .filter((path) => !allowed(path));
  if (badFiles.length > 0) {
    throw new Error(`The tarball contains unexpected files: ${badFiles.join(", ")}`);
  }
  process.stdout.write(`Packed ${pack.filename} with ${(pack.files ?? []).length} files.\n`);

  writeFileSync(
    join(project, "package.json"),
    `${JSON.stringify({ name: "archpilot-package-test", version: "1.0.0", private: true }, null, 2)}\n`,
  );
  mkdirSync(join(project, "src"), { recursive: true });
  writeFileSync(
    join(project, "src", "feature-flags.ts"),
    "export function createFeatureFlag(name: string): string {\n  return `flag:${name}`;\n}\n",
    "utf8",
  );
  writeFileSync(
    join(project, "README.md"),
    "# Package test project\n\nThis project tests the packed ArchPilot CLI.\n",
    "utf8",
  );

  mustRun(npm, ["install", tarball, "--no-audit", "--no-fund"], project);
  const cli = join(project, "node_modules", "archpilot", "dist", "cli.js");
  if (!existsSync(cli)) throw new Error("The installed package does not contain dist/cli.js.");
  const bin = join(project, "node_modules", ".bin", isWindows ? "archpilot.cmd" : "archpilot");
  if (!existsSync(bin))
    throw new Error("The installed package does not expose the archpilot binary.");

  const runCli = (args, timeout = 120_000) =>
    mustRun(process.execPath, [cli, ...args], project, timeout, false);

  const version = runCli(["--version"]).trim();
  const packageVersion = JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  if (version !== packageVersion) {
    throw new Error(`archpilot --version returned "${version}", expected "${packageVersion}".`);
  }

  const help = runCli(["--help"]);
  for (const command of [
    "init",
    "analyze",
    "context",
    "readiness",
    "context-diff",
    "feedback",
    "plan",
    "verify",
    "doctor",
  ]) {
    if (!help.includes(command)) throw new Error(`--help does not list ${command}.`);
  }

  const init = JSON.parse(runCli(["init", "--json"]));
  if (!init.ok) throw new Error("init did not return ok.");

  const analyze = JSON.parse(runCli(["analyze", "--json"]));
  if (!analyze.ok || analyze.counts.indexed < 2) {
    throw new Error("analyze did not index the test project.");
  }

  // The documented smoke command must work. A vague task may correctly return
  // no strong matches; it must not invent files.
  const vagueContext = JSON.parse(runCli(["context", "Add a feature", "--json"]));
  if (!vagueContext.ok || !Array.isArray(vagueContext.relevantFiles)) {
    throw new Error('context did not return a valid result for "Add a feature".');
  }
  if (vagueContext.relevantFiles.length > 0 && vagueContext.minRelevanceScore <= 0) {
    throw new Error("context returned files without a relevance threshold.");
  }

  const context = JSON.parse(runCli(["context", "Add feature flags", "--json"]));
  if (!context.ok || !Array.isArray(context.relevantFiles)) {
    throw new Error("context did not return a valid result.");
  }
  if (!context.relevantFiles.some((file) => file.path === "src/feature-flags.ts")) {
    throw new Error("context did not select src/feature-flags.ts for the feature-flag task.");
  }

  const readiness = JSON.parse(runCli(["readiness", "Add feature flags", "--json"]));
  if (!readiness.ok || typeof readiness.score !== "number") {
    throw new Error("readiness did not return a valid score.");
  }

  const diff = JSON.parse(runCli(["context-diff", "Add feature flags", "--json"]));
  if (!diff.ok || !Array.isArray(diff.added)) {
    throw new Error("context-diff did not return a valid comparison.");
  }

  const feedback = JSON.parse(runCli(["feedback", "helpful", "--json"]));
  if (!feedback.ok || feedback.action !== "recorded") {
    throw new Error("feedback did not store a local event.");
  }
  const exported = JSON.parse(runCli(["feedback", "export", "--json"]));
  if (!exported.ok || exported.action !== "exported") {
    throw new Error("feedback export did not produce an export.");
  }

  const verify = runCli(["verify", "--json"]);
  const verifyResult = JSON.parse(verify);
  if (![0, 1].includes(verifyResult.exitCode)) {
    throw new Error(`verify returned unexpected exit code ${verifyResult.exitCode}.`);
  }

  const doctorOutput = runCli(["doctor", "--json"]);
  const doctor = JSON.parse(doctorOutput);
  if (!doctor.ok) throw new Error("doctor reported failed checks in the clean project.");

  if (!existsSync(join(project, ".archpilot", "config.json"))) {
    throw new Error("The installed CLI did not create .archpilot/config.json.");
  }
  if (existsSync(join(project, ".archipilot"))) {
    throw new Error("The installed CLI created an old .archipilot directory.");
  }

  process.stdout.write("Packed product validation passed.\n");
  process.stdout.write(`  archpilot --version: ${version}\n`);
  process.stdout.write(`  archpilot init: ok\n`);
  process.stdout.write(`  archpilot analyze: ${analyze.counts.indexed} files indexed\n`);
  process.stdout.write(`  archpilot context "Add a feature": ok\n`);
  process.stdout.write(
    `  archpilot context "Add feature flags": ${context.relevantFiles.length} relevant files\n`,
  );
  process.stdout.write(`  archpilot readiness: ${readiness.score}/100\n`);
  process.stdout.write(`  archpilot context-diff: ok\n`);
  process.stdout.write(`  archpilot feedback: recorded and exported locally\n`);
  process.stdout.write(`  archpilot verify: exit ${verifyResult.exitCode}\n`);
  process.stdout.write(`  archpilot doctor: ok\n`);
} finally {
  if (process.env.ARCHPILOT_KEEP_VERIFY === "1") {
    process.stdout.write(`Kept test workspace: ${workspace}\n`);
  } else {
    rmSync(workspace, { recursive: true, force: true, maxRetries: 3 });
  }
}
