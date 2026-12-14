import { existsSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { IndexError } from "../../src/errors.js";
import { NodeSqliteIndex } from "../../src/indexer/nodeSqlite.js";
import { openIndex } from "../../src/indexer/openIndex.js";
import { SqliteIndex } from "../../src/indexer/sqlite.js";
import type { RepositoryIndex } from "../../src/indexer/types.js";
import { cleanupTempRepos, createTempRepo, makeFileRecord } from "../helpers/repo.js";

const require = createRequire(import.meta.url);
const hasNative = (() => {
  try {
    const Database = require("better-sqlite3") as typeof import("better-sqlite3");
    const database = new Database(":memory:");
    database.close();
    return true;
  } catch {
    return false;
  }
})();
const hasNodeSqlite = (() => {
  try {
    require("node:sqlite");
    return true;
  } catch {
    return false;
  }
})();

afterEach(cleanupTempRepos);

function exercise(index: RepositoryIndex, database: string): void {
  const record = makeFileRecord({
    relPath: "src/invite.ts",
    exports: ["createInvite"],
    imports: ["../lib/email"],
    testAssociation: ["tests/invite.test.ts"],
    flags: { tryCatch: true },
    excerpt: "invite helper",
  });
  index.upsertFiles([record]);
  expect(index.count()).toBe(1);
  expect(index.getFile("src/invite.ts")?.exports).toEqual(["createInvite"]);
  expect(index.getFile("src/invite.ts")?.flags.tryCatch).toBe(true);
  expect(index.getFile("src/invite.ts")?.testAssociation).toEqual(["tests/invite.test.ts"]);

  index.setMeta("schema", "1");
  expect(index.getMeta("schema")).toBe("1");

  index.upsertFiles([{ ...record, exports: ["createInvite", "sendInvite"] }]);
  expect(index.getFile("src/invite.ts")?.exports).toHaveLength(2);
  expect(index.removeFilesExcept(new Set())).toBe(1);
  expect(index.count()).toBe(0);
  index.close();

  const reopened = openIndex(database);
  expect(reopened.count()).toBe(0);
  reopened.close();

  expect(existsSync(database)).toBe(true);
}

describe("SQLite index backends", () => {
  describe.skipIf(!hasNative)("better-sqlite3 backend when available", () => {
    it("stores, reads, updates, and removes records", () => {
      const root = createTempRepo();
      const database = join(root, "index.sqlite");
      const index = new SqliteIndex(database);
      expect(index.backend).toBe("better-sqlite3");
      exercise(index, database);
    });
  });

  describe.skipIf(!hasNodeSqlite)("node:sqlite backend when available", () => {
    it("stores, reads, updates, and removes records", () => {
      const root = createTempRepo();
      const database = join(root, "index.sqlite");
      const index = new NodeSqliteIndex(database);
      expect(index.backend).toBe("node:sqlite");
      exercise(index, database);
    });
  });

  it("opens the preferred available backend through openIndex", () => {
    expect(hasNative || hasNodeSqlite).toBe(true);
    const root = createTempRepo();
    const index = openIndex(join(root, "missing", "nested", "index.sqlite"));
    expect(index.backend).toBe(hasNative ? "better-sqlite3" : "node:sqlite");
    expect(existsSync(join(root, "missing", "nested"))).toBe(true);
    index.close();
  });

  it("falls back to node:sqlite when the native binding fails", () => {
    if (!hasNodeSqlite) return;
    const root = createTempRepo();
    const database = join(root, "index.sqlite");
    const index = openIndex(database, {
      nativeFactory: () => {
        throw new Error("Could not locate the bindings file");
      },
    });
    expect(index.backend).toBe("node:sqlite");
    index.close();
  });

  it("reports every attempted backend, the Node.js version, and a fix", () => {
    const root = createTempRepo();
    const database = join(root, "index.sqlite");
    try {
      openIndex(database, {
        nativeFactory: () => {
          throw new Error("native binding unavailable");
        },
        builtinFactory: () => {
          throw new Error("node:sqlite is unavailable");
        },
      });
      throw new Error("expected openIndex to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(IndexError);
      const indexError = error as IndexError;
      expect(indexError.exitCode).toBe(2);
      expect(indexError.message).toContain("better-sqlite3");
      expect(indexError.message).toContain("node:sqlite");
      expect(indexError.message).toContain(process.versions.node);
      expect(indexError.message).toContain("Attempted backends");
      expect(indexError.message).toContain("Fix:");
      expect(indexError.hint).toContain("npm rebuild better-sqlite3");
    }
  });

  it("reports malformed databases clearly and can rebuild after removal", () => {
    if (!hasNative && !hasNodeSqlite) return;
    const root = createTempRepo();
    const database = join(root, "index.sqlite");
    writeFileSync(database, "this is not a sqlite database", "utf8");
    try {
      openIndex(database);
      throw new Error("expected openIndex to throw");
    } catch (error) {
      expect(error).toBeInstanceOf(IndexError);
      const message = (error as IndexError).message;
      expect(message).toContain("better-sqlite3");
      expect(message).toContain("node:sqlite");
    }
    writeFileSync(database, "", "utf8");
    const index = openIndex(database);
    expect(index.count()).toBe(0);
    index.close();
  });
});
