import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { findRepositoryRoot } from "../../src/git/git.js";
import { cleanupTempRepos, createTempRepo } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

describe("repository root detection", () => {
  it("finds the nearest directory that contains .git", () => {
    const root = createTempRepo({
      ".git/HEAD": "ref: refs/heads/main\n",
      "src/deep/file.ts": "export const value = 1;\n",
    });
    expect(findRepositoryRoot(join(root, "src", "deep"))).toBe(root);
  });

  it("falls back to null when no repository marker exists", () => {
    const root = createTempRepo({ "file.txt": "hello\n" });
    expect(findRepositoryRoot(root)).toBeNull();
  });
});
