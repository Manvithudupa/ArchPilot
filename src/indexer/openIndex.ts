import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { IndexError } from "../errors.js";
import { NodeSqliteIndex } from "./nodeSqlite.js";
import { SqliteIndex } from "./sqlite.js";
import type { RepositoryIndex } from "./types.js";

export interface IndexBackendAttempt {
  backend: string;
  error: string;
}

export interface OpenIndexOptions {
  /**
   * Test-only factories. Production callers must not pass these, so every
   * command uses the same backend selection logic.
   */
  nativeFactory?: () => RepositoryIndex;
  builtinFactory?: () => RepositoryIndex;
}

function firstLine(error: unknown, maxLength = 300): string {
  const message = error instanceof Error ? error.message : String(error);
  const line = message.split(/\r?\n/)[0] ?? message;
  return line.length > maxLength ? `${line.slice(0, maxLength)}...` : line;
}

function backendError(databasePath: string, attempts: IndexBackendAttempt[]): IndexError {
  const lines = attempts.map((attempt) => `- ${attempt.backend}: ${attempt.error}`);
  const message = [
    `Cannot open the local SQLite index at "${databasePath}".`,
    "Attempted backends:",
    ...lines,
    `Detected Node.js: ${process.version}.`,
    "Fix: if the database file is corrupt, delete it and run `archpilot analyze --full`. Otherwise use Node.js 22.5 or newer for the built-in node:sqlite backend, or run `npm rebuild better-sqlite3` and allow npm install scripts for the native backend.",
  ].join("\n");
  return new IndexError(message, {
    hint: "If the database is corrupt, delete .archpilot/index/archpilot.sqlite and run `archpilot analyze --full`. Otherwise run `npm rebuild better-sqlite3`, or use Node.js 22.5+ so ArchPilot can use node:sqlite.",
    cause: undefined,
  });
}

/**
 * Open the local index through one abstraction.
 *
 * The native better-sqlite3 binding is preferred. Node's built-in SQLite is
 * used when the native binding fails to load or open. Both backends use the
 * same schema and repository-relative records.
 */
export function openIndex(databasePath: string, options: OpenIndexOptions = {}): RepositoryIndex {
  try {
    mkdirSync(dirname(databasePath), { recursive: true });
  } catch (error) {
    throw new IndexError(
      `Cannot create the index directory "${dirname(databasePath)}": ${firstLine(error)}`,
      { hint: "Check write permissions for .archpilot/index/ and try again.", cause: error },
    );
  }

  const attempts: IndexBackendAttempt[] = [];
  const nativeFactory = options.nativeFactory ?? (() => new SqliteIndex(databasePath));
  const builtinFactory = options.builtinFactory ?? (() => new NodeSqliteIndex(databasePath));

  try {
    return nativeFactory();
  } catch (error) {
    attempts.push({ backend: "better-sqlite3", error: firstLine(error) });
  }

  try {
    return builtinFactory();
  } catch (error) {
    attempts.push({ backend: "node:sqlite", error: firstLine(error) });
  }

  throw backendError(databasePath, attempts);
}

export function indexBackendSummary(attempt: IndexBackendAttempt[]): string {
  return attempt.map((entry) => `${entry.backend}: ${entry.error}`).join("; ");
}
