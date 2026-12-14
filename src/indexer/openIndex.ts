import { NodeSqliteIndex } from "./nodeSqlite.js";
import { SqliteIndex } from "./sqlite.js";
import type { RepositoryIndex } from "./types.js";

function firstLine(error: unknown): string {
  const message = error instanceof Error ? error.message : String(error);
  return message.split(/\r?\n/)[0] ?? message;
}

/**
 * Prefer the native better-sqlite3 binding. Fall back to Node's built-in
 * SQLite when the native binding is unavailable (for example when npm blocks
 * install scripts). Both backends use the same schema.
 */
export function openIndex(databasePath: string): RepositoryIndex {
  let primaryError: unknown;
  try {
    return new SqliteIndex(databasePath);
  } catch (error) {
    primaryError = error;
  }

  try {
    return new NodeSqliteIndex(databasePath);
  } catch (fallbackError) {
    throw new Error(
      `Cannot open the local SQLite index. better-sqlite3: ${firstLine(primaryError)}; node:sqlite: ${firstLine(fallbackError)}`,
      { cause: primaryError },
    );
  }
}
