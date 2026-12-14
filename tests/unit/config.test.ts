import { existsSync } from "node:fs";
import { afterEach, describe, expect, it } from "vitest";
import {
  createDefaultConfig,
  loadConfig,
  validateConfig,
  writeDefaultConfig,
} from "../../src/config/config.js";
import { ConfigError } from "../../src/errors.js";
import { cleanupTempRepos, createTempRepo } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

describe("configuration", () => {
  it("provides the documented defaults", () => {
    const config = createDefaultConfig();
    expect(config.version).toBe(1);
    expect(config.include).toEqual([
      "src/**",
      "app/**",
      "lib/**",
      "packages/**",
      "tests/**",
      "test/**",
      "migrations/**",
    ]);
    expect(config.ignore).toContain("node_modules/**");
    expect(config.ignore).toContain(".archpilot/**");
    expect(config.maxFileSizeKb).toBe(500);
    expect(config.provider.name).toBe("none");
    expect(config.output).toEqual({ writeAgentsFile: false, maxContextFiles: 12 });
    expect(config.ranking).toEqual({ minRelevanceScore: 3 });
    expect(config.feedback).toEqual({ enabled: true });
  });

  it("accepts a valid configuration", () => {
    const config = validateConfig(createDefaultConfig());
    expect(config.provider.name).toBe("none");
  });

  it("rejects an unknown provider with an actionable error", () => {
    const input = createDefaultConfig() as unknown as Record<string, unknown>;
    input.provider = { name: "mystery" };
    expect(() => validateConfig(input)).toThrow(ConfigError);
    try {
      validateConfig(input);
    } catch (error) {
      expect((error as ConfigError).exitCode).toBe(2);
      expect((error as Error).message).toContain("provider.name");
    }
  });

  it("rejects invalid sizes and file counts", () => {
    const input = structuredClone(createDefaultConfig()) as unknown as Record<string, unknown>;
    input.maxFileSizeKb = 0;
    expect(() => validateConfig(input)).toThrow(/maxFileSizeKb/);

    const input2 = structuredClone(createDefaultConfig()) as unknown as Record<string, unknown>;
    input2.output = { writeAgentsFile: true, maxContextFiles: 0 };
    expect(() => validateConfig(input2)).toThrow(/maxContextFiles/);
  });

  it("rejects an invalid relevance threshold", () => {
    const input = structuredClone(createDefaultConfig()) as unknown as Record<string, unknown>;
    input.ranking = { minRelevanceScore: 0 };
    expect(() => validateConfig(input)).toThrow(/minRelevanceScore/);
  });

  it("accepts an older configuration without a ranking section", () => {
    const older = structuredClone(createDefaultConfig()) as unknown as Record<string, unknown>;
    delete older.ranking;
    const config = validateConfig(older);
    expect(config.ranking.minRelevanceScore).toBe(3);
  });

  it("rejects a wrong schema version and empty include list", () => {
    const input = structuredClone(createDefaultConfig()) as unknown as Record<string, unknown>;
    input.version = 2;
    input.include = [];
    expect(() => validateConfig(input)).toThrow(/version.*1/);
  });

  it("writes a default config without overwriting an existing file", () => {
    const root = createTempRepo();
    const first = writeDefaultConfig(root);
    expect(first.created).toBe(true);
    expect(existsSync(first.path)).toBe(true);
    expect(loadConfig(root).provider.name).toBe("none");

    const second = writeDefaultConfig(root);
    expect(second.created).toBe(false);
  });

  it("fails with exit code 2 when the configuration is missing", () => {
    const root = createTempRepo();
    try {
      loadConfig(root);
      throw new Error("expected loadConfig to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(ConfigError);
      expect((error as ConfigError).exitCode).toBe(2);
    }
  });
});
