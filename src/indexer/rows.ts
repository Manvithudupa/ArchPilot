import type { FileRecord, FileRole, Language } from "../types.js";

export interface FileRow {
  rel_path: string;
  abs_path: string;
  language: string;
  size: number;
  mtime_ms: number;
  content_hash: string;
  imports: string;
  exports: string;
  symbols: string;
  role: string;
  is_test: number;
  test_association: string;
  flags: string;
  git_status: string | null;
  excerpt: string;
  parse_error: number;
}

function parseArray(value: string): string[] {
  try {
    const parsed: unknown = JSON.parse(value);
    return Array.isArray(parsed)
      ? parsed.filter((entry): entry is string => typeof entry === "string")
      : [];
  } catch {
    return [];
  }
}

function parseFlags(value: string): Record<string, boolean> {
  try {
    const parsed: unknown = JSON.parse(value);
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
    const flags: Record<string, boolean> = {};
    for (const [key, entry] of Object.entries(parsed)) {
      if (entry === true) flags[key] = true;
    }
    return flags;
  } catch {
    return {};
  }
}

export function rowToRecord(row: FileRow): FileRecord {
  return {
    relPath: row.rel_path,
    absPath: row.abs_path,
    language: row.language as Language,
    size: row.size,
    mtimeMs: row.mtime_ms,
    hash: row.content_hash,
    imports: parseArray(row.imports),
    exports: parseArray(row.exports),
    symbols: parseArray(row.symbols),
    role: row.role as FileRole,
    isTest: row.is_test === 1,
    testAssociation: parseArray(row.test_association),
    flags: parseFlags(row.flags),
    gitStatus: row.git_status,
    excerpt: row.excerpt,
    parseError: row.parse_error === 1,
  };
}
