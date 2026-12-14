import { afterEach, describe, expect, it } from "vitest";
import { runVerify, exitCodeForFindings, type Finding } from "../../src/commands/verify.js";
import { CliError, ConfigError } from "../../src/errors.js";
import { cleanupTempRepos, createTempRepo } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

describe("verification exit codes", () => {
  it("returns 0 when no errors are found", () => {
    const findings: Finding[] = [
      { level: "warning", check: "demo", message: "review this" },
      { level: "info", check: "demo", message: "observation" },
    ];
    expect(exitCodeForFindings(findings)).toBe(0);
  });

  it("returns 1 when any error is found", () => {
    const findings: Finding[] = [
      { level: "info", check: "demo", message: "observation" },
      { level: "error", check: "demo", message: "failed" },
    ];
    expect(exitCodeForFindings(findings)).toBe(1);
  });

  it("returns 2 when the configuration is invalid or missing", () => {
    const root = createTempRepo();
    expect(() => runVerify({ cwd: root, json: true, color: false })).toThrow();
    try {
      runVerify({ cwd: root, json: true, color: false });
    } catch (error) {
      expect((error as { exitCode?: number }).exitCode).toBe(2);
    }
  });

  it("documents unexpected errors as exit code 3", () => {
    expect(new CliError("unexpected").exitCode).toBe(3);
    expect(new ConfigError("bad config").exitCode).toBe(2);
  });

  it("returns 2 when a malformed configuration is present", () => {
    const root = createTempRepo({
      ".archpilot/config.json": "{ broken",
    });
    try {
      runVerify({ cwd: root, json: true, color: false });
    } catch (error) {
      expect((error as { exitCode?: number }).exitCode).toBe(2);
    }
  });
});
