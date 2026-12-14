import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runAnalyze } from "../../src/commands/analyze.js";
import { runContext } from "../../src/commands/context.js";
import { runFeedback } from "../../src/commands/feedback.js";
import { runInit } from "../../src/commands/init.js";
import { cleanupTempRepos, createTempRepo } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

const options = { json: true, color: false } as const;

function repo() {
  return createTempRepo({
    "package.json": JSON.stringify({
      name: "feedback-demo",
      scripts: { test: "vitest run" },
      dependencies: { express: "^4.19.0" },
      devDependencies: { vitest: "^2.0.0" },
    }),
    "src/services/auth-service.ts":
      "export async function startOAuthLogin(provider: string) { return { provider }; }\n",
    "tests/auth-service.test.ts":
      'import { startOAuthLogin } from "../src/services/auth-service";\nexport const testValue = startOAuthLogin;\n',
  });
}

describe("local feedback", () => {
  it("stores feedback and exports no source or raw task text", () => {
    const root = repo();
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    runContext({ cwd: root, task: "Add OAuth login", ...options });

    const recorded = runFeedback({ cwd: root, kind: "helpful", ...options });
    expect(recorded.action).toBe("recorded");
    const local = readFileSync(join(root, ".archpilot", "feedback.jsonl"), "utf8");
    expect(local).toContain("Add OAuth login");
    expect(local).toContain("src/services/auth-service.ts");

    const exported = runFeedback({ cwd: root, kind: "export", ...options });
    expect(exported.action).toBe("exported");
    const data = JSON.parse(
      readFileSync(join(root, ".archpilot", "feedback-export.json"), "utf8"),
    ) as {
      events: { selectedFiles: string[]; taskCategory: string | null }[];
      privacy: string;
    };
    expect(data.events).toHaveLength(1);
    expect(data.events[0]?.selectedFiles[0]).toMatch(/^sha256:/);
    expect(data.events[0]?.taskCategory).toBeNull();
    const text = JSON.stringify(data);
    expect(text).not.toContain("Add OAuth login");
    expect(text).not.toContain("startOAuthLogin");
    expect(text).not.toContain("export async function");
    expect(data.privacy).toContain("No source code");
  });

  it("records wrong-files with a reason", () => {
    const root = repo();
    runInit({ cwd: root, ...options });
    runAnalyze({ cwd: root, ...options });
    runContext({ cwd: root, task: "Add OAuth login", ...options });
    runFeedback({ cwd: root, kind: "wrong-files", ...options });
    const event = JSON.parse(
      readFileSync(join(root, ".archpilot", "feedback.jsonl"), "utf8").trim(),
    ) as { helpful: boolean; reason: string };
    expect(event.helpful).toBe(false);
    expect(event.reason).toBe("wrong-files");
  });
});
