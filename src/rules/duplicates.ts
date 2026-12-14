import { baseName, sourceBaseName } from "../parsers/language.js";
import type { FileRecord } from "../types.js";

export interface DuplicateUtility {
  name: string;
  paths: string[];
}

const UTILITY_PATH = /(?:^|\/)(?:lib|utils?|helpers?|shared|common)\//;

export function findDuplicateUtilities(files: FileRecord[]): DuplicateUtility[] {
  const symbols = new Map<string, string[]>();
  for (const file of files) {
    if (!UTILITY_PATH.test(file.relPath)) continue;
    for (const exported of file.exports) {
      const existing = symbols.get(exported) ?? [];
      existing.push(file.relPath);
      symbols.set(exported, existing);
    }
  }

  return [...symbols.entries()]
    .filter(([, paths]) => new Set(paths).size > 1)
    .map(([name, paths]) => ({ name, paths: [...new Set(paths)].sort().slice(0, 5) }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 10);
}

export function findDuplicateFileNames(files: FileRecord[]): DuplicateUtility[] {
  const names = new Map<string, string[]>();
  for (const file of files) {
    if (file.isTest) continue;
    if (
      ["index", "package", "__init__", "main", "mod", "route"].includes(
        sourceBaseName(file.relPath),
      )
    ) {
      continue;
    }
    if (file.role === "documentation" || file.role === "manifest") continue;
    const key = baseName(file.relPath);
    const existing = names.get(key) ?? [];
    existing.push(file.relPath);
    names.set(key, existing);
  }

  return [...names.entries()]
    .filter(([, paths]) => paths.length > 1)
    .map(([name, paths]) => ({ name, paths: paths.sort().slice(0, 5) }))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 10);
}
