import { afterEach, describe, expect, it } from "vitest";
import { runAnalyze } from "../../src/commands/analyze.js";
import { runInit } from "../../src/commands/init.js";
import { runReadiness } from "../../src/commands/readiness.js";
import { cleanupTempRepos, createTempRepo, writeRepoFiles } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

const options = { json: true, color: false } as const;

describe("agent readiness", () => {
  it("increases when relevant files, tests, and rules are added", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({
        name: "readiness-demo",
        scripts: { test: "vitest run", typecheck: "tsc --noEmit" },
        dependencies: { express: "^4.19.0" },
        devDependencies: { vitest: "^2.0.0" },
      }),
      "src/services/auth-service.ts":
        "export async function startOAuthLogin(provider: string) { return { provider }; }\n",
    });
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    const low = runReadiness({ cwd: root, task: "Add OAuth login", ...options });

    writeRepoFiles(root, {
      "src/routes/auth.ts":
        'import { startOAuthLogin } from "../services/auth-service";\nexport const authRoute = () => startOAuthLogin("github");\n',
      "tests/auth-service.test.ts":
        'import { startOAuthLogin } from "../src/services/auth-service";\nexport const testValue = startOAuthLogin;\n',
      "AGENTS.md":
        "# Rules\n\n- Keep route handlers thin.\n- Add a test for every behavior change.\n",
    });
    runAnalyze({ cwd: root, ...options });
    const high = runReadiness({ cwd: root, task: "Add OAuth login", ...options });

    expect(high.score).toBeGreaterThan(low.score);
    expect(high.missingTests).toEqual([]);
    expect(high.strongCoverage.join(" ")).toMatch(/auth-service|auth/i);
    expect(high.recommendedNextStep).toMatch(/auth-service/);
    expect(high.confidence).toMatch(/medium|high/);
  });

  it("reports missing information for an unrelated task", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({ name: "empty-demo", scripts: { test: "vitest run" } }),
      "src/index.ts": "export const value = 1;\n",
    });
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    const result = runReadiness({ cwd: root, task: "Improve lunar hydroponics", ...options });
    expect(result.score).toBeLessThan(60);
    expect(result.missingInformation.length).toBeGreaterThan(0);
    expect(result.likelyFiles).toEqual([]);
  });
});
