import Database from "better-sqlite3";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { FileRecord } from "../types.js";
import { rowToRecord, type FileRow } from "./rows.js";
import { SCHEMA_SQL } from "./schema.js";
import type { RepositoryIndex } from "./types.js";

export class SqliteIndex implements RepositoryIndex {
  readonly backend = "better-sqlite3";
  private readonly db: Database.Database;

  constructor(databasePath: string) {
    mkdirSync(dirname(databasePath), { recursive: true });
    this.db = new Database(databasePath);
    this.db.pragma("journal_mode = WAL");
    this.db.exec(SCHEMA_SQL);
  }

  upsertFiles(files: FileRecord[]): void {
    const statement = this.db.prepare(`
      INSERT INTO files (
        rel_path, abs_path, language, size, mtime_ms, content_hash, imports, exports,
        symbols, role, is_test, test_association, flags, git_status, excerpt, parse_error
      ) VALUES (
        @relPath, @absPath, @language, @size, @mtimeMs, @hash, @imports, @exports,
        @symbols, @role, @isTest, @testAssociation, @flags, @gitStatus, @excerpt, @parseError
      )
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

    const writeAll = this.db.transaction((records: FileRecord[]) => {
      for (const file of records) {
        statement.run({
          relPath: file.relPath,
          absPath: file.absPath,
          language: file.language,
          size: file.size,
          mtimeMs: file.mtimeMs,
          hash: file.hash,
          imports: JSON.stringify(file.imports),
          exports: JSON.stringify(file.exports),
          symbols: JSON.stringify(file.symbols),
          role: file.role,
          isTest: file.isTest ? 1 : 0,
          testAssociation: JSON.stringify(file.testAssociation),
          flags: JSON.stringify(file.flags),
          gitStatus: file.gitStatus,
          excerpt: file.excerpt,
          parseError: file.parseError ? 1 : 0,
        });
      }
    });
    writeAll(files);
  }

  getFile(relPath: string): FileRecord | null {
    const row = this.db.prepare("SELECT * FROM files WHERE rel_path = ?").get(relPath) as
      | FileRow
      | undefined;
    return row ? rowToRecord(row) : null;
  }

  listFiles(): FileRecord[] {
    const rows = this.db.prepare("SELECT * FROM files ORDER BY rel_path").all() as FileRow[];
    return rows.map(rowToRecord);
  }

  removeFilesExcept(relPaths: Set<string>): number {
    const rows = this.db.prepare("SELECT rel_path FROM files").all() as { rel_path: string }[];
    const remove = this.db.prepare("DELETE FROM files WHERE rel_path = ?");
    const transaction = this.db.transaction((stale: string[]) => {
      for (const relPath of stale) remove.run(relPath);
    });
    const stale = rows.map((row) => row.rel_path).filter((relPath) => !relPaths.has(relPath));
    transaction(stale);
    return stale.length;
  }

  count(): number {
    const row = this.db.prepare("SELECT COUNT(*) AS count FROM files").get() as { count: number };
    return row.count;
  }

  setMeta(key: string, value: string): void {
    this.db
      .prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(key, value);
  }

  getMeta(key: string): string | null {
    const row = this.db.prepare("SELECT value FROM meta WHERE key = ?").get(key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  }

  close(): void {
    try {
      this.db.pragma("wal_checkpoint(TRUNCATE)");
    } catch {
      // Checkpoint is best-effort; closing is what matters.
    }
    this.db.close();
  }
}
