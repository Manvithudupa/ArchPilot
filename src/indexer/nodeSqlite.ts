import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { FileRecord } from "../types.js";
import { rowToRecord, type FileRow } from "./rows.js";
import { SCHEMA_SQL } from "./schema.js";
import type { RepositoryIndex } from "./types.js";

const require = createRequire(import.meta.url);

type NodeSqliteModule = typeof import("node:sqlite");

/**
 * Fallback index for environments where the native better-sqlite3 binding is
 * unavailable. node:sqlite is built into Node.js 22.5 and newer.
 */
export class NodeSqliteIndex implements RepositoryIndex {
  readonly backend = "node:sqlite";
  private readonly db: DatabaseSync;

  constructor(databasePath: string) {
    mkdirSync(dirname(databasePath), { recursive: true });
    const { DatabaseSync: Database } = require("node:sqlite") as NodeSqliteModule;
    const database = new Database(databasePath);
    try {
      database.exec("PRAGMA journal_mode = WAL");
      database.exec(SCHEMA_SQL);
      this.db = database;
    } catch (error) {
      try {
        database.close();
      } catch {
        // Preserve the original failure.
      }
      throw error;
    }
  }

  private transaction<T>(operation: () => T): T {
    this.db.exec("BEGIN");
    try {
      const result = operation();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      try {
        this.db.exec("ROLLBACK");
      } catch {
        // Preserve the original failure.
      }
      throw error;
    }
  }

  upsertFiles(files: FileRecord[]): void {
    const statement = this.db.prepare(`
      INSERT INTO files (
        rel_path, abs_path, language, size, mtime_ms, content_hash, imports, exports,
        symbols, role, is_test, test_association, flags, git_status, excerpt, parse_error
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(rel_path) DO UPDATE SET
        abs_path = excluded.abs_path,
        language = excluded.language,
        size = excluded.size,
        mtime_ms = excluded.mtime_ms,
        content_hash = excluded.content_hash,
        imports = excluded.imports,
        exports = excluded.exports,
        symbols = excluded.symbols,
        role = excluded.role,
        is_test = excluded.is_test,
        test_association = excluded.test_association,
        flags = excluded.flags,
        git_status = excluded.git_status,
        excerpt = excluded.excerpt,
        parse_error = excluded.parse_error
    `);

    this.transaction(() => {
      for (const file of files) {
        statement.run(
          file.relPath,
          file.absPath,
          file.language,
          file.size,
          file.mtimeMs,
          file.hash,
          JSON.stringify(file.imports),
          JSON.stringify(file.exports),
          JSON.stringify(file.symbols),
          file.role,
          file.isTest ? 1 : 0,
          JSON.stringify(file.testAssociation),
          JSON.stringify(file.flags),
          file.gitStatus,
          file.excerpt,
          file.parseError ? 1 : 0,
        );
      }
    });
  }

  getFile(relPath: string): FileRecord | null {
    const row = this.db.prepare("SELECT * FROM files WHERE rel_path = ?").get(relPath) as
      FileRow | undefined;
    return row ? rowToRecord(row) : null;
  }

  listFiles(): FileRecord[] {
    const rows = this.db
      .prepare("SELECT * FROM files ORDER BY rel_path")
      .all() as unknown as FileRow[];
    return rows.map(rowToRecord);
  }

  removeFilesExcept(relPaths: Set<string>): number {
    const rows = this.db.prepare("SELECT rel_path FROM files").all() as unknown as {
      rel_path: string;
    }[];
    const remove = this.db.prepare("DELETE FROM files WHERE rel_path = ?");
    const stale = rows.map((row) => row.rel_path).filter((relPath) => !relPaths.has(relPath));
    this.transaction(() => {
      for (const relPath of stale) remove.run(relPath);
    });
    return stale.length;
  }

  count(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM files").get() as
      { count: number } | undefined;
    return row?.count ?? 0;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare(
        "INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      )
      .run(key, value);
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
      { value: string } | undefined;
    return row?.value ?? null;
  }

  close(): void {
    try {
      this.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    } catch {
      // Checkpoint is best-effort; closing is what matters.
    }
    this.db.close();
  }
}
