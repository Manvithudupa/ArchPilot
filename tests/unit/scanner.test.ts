import { chmodSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { createDefaultConfig } from "../../src/config/config.js";
import { createIgnoreMatcher, matchesInclude } from "../../src/scanner/ignore.js";
import { walkRepository } from "../../src/scanner/scan.js";
import { cleanupTempRepos, createTempRepo } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

describe("scanner", () => {
  it("respects gitignore, default ignores, include patterns, and secret files", () => {
    const root = createTempRepo({
      ".gitignore": "src/ignored.ts\n*.log\n",
      "src/good.ts": "export const good = true;\n",
      "src/ignored.ts": "export const ignored = true;\n",
      "src/debug.log": "log\n",
      "src/script.rb": "puts :hello\n",
      "node_modules/pkg/index.js": "module.exports = 1;\n",
      "dist/bundle.js": "console.log(1);\n",
      "coverage/out.js": "console.log(1);\n",
      ".env": "SECRET=value\n",
      ".env.local": "LOCAL_SECRET=value\n",
      ".npmrc": "//registry.npmjs.org/:_authToken=npm_secret_token_value\n",
      "keys/id_rsa": "-----BEGIN RSA PRIVATE KEY-----\nMIIE\n-----END RSA PRIVATE KEY-----\n",
      "config/credentials.json": '{"password":"do-not-read"}\n',
      "assets/logo.png": "\u0000\u0001binary\u0000",
      "README.md": "# Demo\n",
      "docs/guide.md": "# Guide\n",
    });
    const result = walkRepository(root, createDefaultConfig());
    const paths = result.files.map((file) => file.relPath);

    expect(paths).toContain("src/good.ts");
    expect(paths).toContain("README.md");
    expect(paths).toContain("docs/guide.md");
    expect(paths).not.toContain("src/ignored.ts");
    expect(paths).not.toContain("src/debug.log");
    expect(paths.some((path) => path.startsWith("node_modules/"))).toBe(false);
    expect(paths.some((path) => path.startsWith("dist/"))).toBe(false);
    expect(paths.some((path) => path.startsWith("coverage/"))).toBe(false);
    expect(paths).not.toContain(".env");
    expect(paths).not.toContain(".env.local");
    expect(paths).not.toContain(".npmrc");
    expect(paths).not.toContain("keys/id_rsa");
    expect(paths).not.toContain("config/credentials.json");
    expect(paths).not.toContain("assets/logo.png");
    expect(result.stats.sensitive).toBeGreaterThanOrEqual(5);
    expect(result.stats.unsupported).toBeGreaterThanOrEqual(1);
    expect(result.stats.ignoredFiles).toBeGreaterThanOrEqual(2);
    expect(result.stats.ignoredDirectories).toContain("node_modules");
    expect(result.stats.ignoredDirectories).toContain("dist");
    expect(result.stats.ignoredDirectories).toContain("coverage");
  });

  it("supports negated ignore patterns without scanning default ignored directories", () => {
    const root = createTempRepo({
      ".gitignore": "src/**\n!src/keep.ts\n",
      "src/drop.ts": "export const drop = 1;\n",
      "src/keep.ts": "export const keep = 1;\n",
      "node_modules/pkg/index.js": "module.exports = 1;\n",
    });
    const result = walkRepository(root, createDefaultConfig());
    const paths = result.files.map((file) => file.relPath);
    expect(paths).toContain("src/keep.ts");
    expect(paths).not.toContain("src/drop.ts");
    expect(paths.some((path) => path.startsWith("node_modules/"))).toBe(false);
  });

  it("matches include globs and always indexes root manifests", () => {
    expect(matchesInclude("src/a/b.ts", ["src/**"])).toBe(true);
    expect(matchesInclude("other/a.ts", ["src/**"])).toBe(false);

    const root = createTempRepo({
      "src/a.ts": "export const a = 1;\n",
      "tools/helper.ts": "export const helper = 1;\n",
      "main.go": "package main\nfunc main() {}\n",
      "package.json": JSON.stringify({ name: "demo" }),
    });
    const result = walkRepository(root, createDefaultConfig());
    const paths = result.files.filter((file) => file.isIncluded).map((file) => file.relPath);
    expect(paths).toContain("src/a.ts");
    expect(paths).toContain("main.go");
    expect(paths).toContain("package.json");
    expect(paths).not.toContain("tools/helper.ts");
  });

  it("builds an ignore matcher that exposes read patterns", () => {
    const root = createTempRepo({ ".gitignore": "*.tmp\n!important.tmp\n" });
    const matcher = createIgnoreMatcher(root, ["build/**"]);
    expect(matcher.hasNegations).toBe(true);
    expect(matcher.isIgnored("file.tmp", false)).toBe(true);
    expect(matcher.isIgnored("important.tmp", false)).toBe(false);
    expect(matcher.isIgnored("build", true)).toBe(true);
  });

  it("skips oversized files but keeps metadata", () => {
    const root = createTempRepo({
      "src/huge.ts": `export const value = "${"x".repeat(3000)}";\n`,
    });
    const config = createDefaultConfig();
    config.maxFileSizeKb = 1;
    const result = walkRepository(root, config);
    const huge = result.files.find((file) => file.relPath === "src/huge.ts");
    expect(huge).toBeDefined();
    expect(huge?.contentReadable).toBe(false);
    expect(result.stats.tooLarge).toBe(1);
  });

  it("handles an empty repository", () => {
    const root = createTempRepo();
    const result = walkRepository(root, createDefaultConfig());
    expect(result.files).toEqual([]);
    expect(result.stats.filesConsidered).toBe(0);
  });

  it("respects .archpilotignore and ignores generated ArchPilot directories", () => {
    const root = createTempRepo({
      ".archpilotignore": "src/generated/**\n",
      "src/keep.ts": "export const keep = 1;\n",
      "src/generated/hidden.ts": "export const hidden = 1;\n",
      ".archpilot/index/archpilot.sqlite": "not a database",
      ".archpilot/generated/task.md": "generated",
    });
    const result = walkRepository(root, createDefaultConfig());
    const paths = result.files.map((file) => file.relPath);
    expect(paths).toContain("src/keep.ts");
    expect(paths).not.toContain("src/generated/hidden.ts");
    expect(paths.some((path) => path.startsWith(".archpilot/"))).toBe(false);
    expect(result.stats.ignoredDirectories).toContain(".archpilot");
  });

  it("skips symlinks instead of following them", () => {
    const root = createTempRepo({
      "src/real.ts": "export const real = 1;\n",
      "outside.txt": "outside data\n",
    });
    try {
      symlinkSync(join(root, "outside.txt"), join(root, "src", "link.ts"));
    } catch {
      return;
    }
    const result = walkRepository(root, createDefaultConfig());
    const paths = result.files.map((file) => file.relPath);
    expect(paths).toContain("src/real.ts");
    expect(paths).not.toContain("src/link.ts");
    expect(result.stats.symlinks).toBeGreaterThanOrEqual(1);
  });

  it.skipIf(process.platform === "win32")(
    "marks unreadable files without crashing the scan",
    () => {
      const root = createTempRepo({
        "src/readable.ts": "export const readable = 1;\n",
        "src/unreadable.ts": "export const secret = 1;\n",
      });
      chmodSync(join(root, "src", "unreadable.ts"), 0o000);
      try {
        const result = walkRepository(root, createDefaultConfig());
        expect(result.files.map((file) => file.relPath)).toContain("src/unreadable.ts");
        expect(result.notes.every((note) => typeof note === "string")).toBe(true);
      } finally {
        chmodSync(join(root, "src", "unreadable.ts"), 0o644);
      }
    },
  );
});
