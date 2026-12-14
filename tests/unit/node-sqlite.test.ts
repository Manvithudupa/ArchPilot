import { createRequire } from "node:module";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { NodeSqliteIndex } from "../../src/indexer/nodeSqlite.js";
import { cleanupTempRepos, createTempRepo, makeFileRecord } from "../helpers/repo.js";

const require = createRequire(import.meta.url);
const hasNodeSqlite = (() => {
  try {
    require("node:sqlite");
    return true;
  } catch {
    return false;
  }
})();

afterEach(cleanupTempRepos);

describe.skipIf(!hasNodeSqlite)("node:sqlite index backend", () => {
  it("stores, reads, updates, and removes file records", () => {
    const root = createTempRepo();
    const database = join(root, "index.sqlite");
    const index = new NodeSqliteIndex(database);
    expect(index.backend).toBe("node:sqlite");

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

    index.setMeta("version", "1");
    expect(index.getMeta("version")).toBe("1");

    index.upsertFiles([{ ...record, exports: ["createInvite", "sendInvite"] }]);
    expect(index.getFile("src/invite.ts")?.exports).toHaveLength(2);

    expect(index.removeFilesExcept(new Set())).toBe(1);
    expect(index.count()).toBe(0);
    index.close();

    const reopened = new NodeSqliteIndex(database);
    expect(reopened.count()).toBe(0);
    reopened.close();
  });
});
