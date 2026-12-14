import { afterEach, describe, expect, it } from "vitest";
import { runAnalyze } from "../../src/commands/analyze.js";
import { runContext } from "../../src/commands/context.js";
import { runContextDiff } from "../../src/commands/contextDiff.js";
import { runInit } from "../../src/commands/init.js";
import { CliError } from "../../src/errors.js";
import { cleanupTempRepos, createTempRepo, readRepoFile, writeRepoFiles } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

const options = { json: true, color: false } as const;

function authRepo() {
  return createTempRepo({
    "package.json": JSON.stringify({
      name: "diff-demo",
      scripts: { test: "vitest run" },
      dependencies: { express: "^4.19.0" },
      devDependencies: { vitest: "^2.0.0" },
    }),
    "src/services/auth-service.ts":
      "export async function startOAuthLogin(provider: string) { return { provider }; }\n",
    "src/routes/auth.ts":
      'import { startOAuthLogin } from "../services/auth-service";\nexport const authRoute = () => startOAuthLogin("github");\n',
    "tests/auth-service.test.ts":
      'import { startOAuthLogin } from "../src/services/auth-service";\nexport const testValue = startOAuthLogin;\n',
  });
}

describe("context diff", () => {
  it("reports files added since the last context snapshot", () => {
    const root = authRepo();
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    const first = runContext({ cwd: root, task: "Add OAuth login", ...options });
    expect(first.snapshotPath).not.toBeNull();

    writeRepoFiles(root, {
      "src/services/auth-extra.ts":
        "export async function startOAuthLoginWithPkce(provider: string) { return { provider }; }\n",
    });
    runAnalyze({ cwd: root, ...options });
    const diff = runContextDiff({ cwd: root, task: "Add OAuth login", ...options });
    expect(diff.added).toContain("src/services/auth-extra.ts");
    expect(diff.domainChange.after).toBe("Authentication and permissions");
    const markdown = readRepoFile(root, diff.outputPath as string);
    expect(markdown).toContain("Added:");
    expect(markdown).toContain("src/services/auth-extra.ts");
  });

  it("fails with exit code 2 when no snapshot exists", () => {
    const root = authRepo();
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    try {
      runContextDiff({ cwd: root, task: "Add OAuth login", ...options });
      throw new Error("expected context-diff to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(CliError);
      expect((error as CliError).exitCode).toBe(2);
    }
  });
});
