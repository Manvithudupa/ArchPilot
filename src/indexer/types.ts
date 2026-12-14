import type { FileRecord } from "../types.js";

/**
 * The index is a rebuildable cache. The repository remains the source of truth.
 */
export interface RepositoryIndex {
  readonly backend: string;
  upsertFiles(files: FileRecord[]): void;
  getFile(relPath: string): FileRecord | null;
  listFiles(): FileRecord[];
  removeFilesExcept(relPaths: Set<string>): number;
  count(): number;
  setMeta(key: string, value: string): void;
  getMeta(key: string): string | null;
  close(): void;
}
