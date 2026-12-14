import type { FileRecord } from "../types.js";

function stripExtension(value: string): string {
  const slash = value.lastIndexOf("/");
  const dot = value.lastIndexOf(".");
  return dot > slash && dot > 0 ? value.slice(0, dot) : value;
}

function normalizeTarget(relPath: string): string {
  const withoutExtension = stripExtension(relPath.replace(/\\/g, "/"));
  return withoutExtension.replace(/\/index$/i, "");
}

function normalizeSpecifier(specifier: string): string | null {
  let value = specifier.split("?")[0] ?? specifier;
  value = value.replace(/\\/g, "/");
  if (value.startsWith("@/") || value.startsWith("~/")) value = value.slice(2);
  value = value.replace(/^(?:\.\.?\/)+/, "");
  if (!value || value.startsWith("/") || /^[a-z]+:/i.test(value)) return null;
  value = stripExtension(value);
  value = value.replace(/\/index$/i, "");
  return value || null;
}

/**
 * Resolve a local import to one repository file. This is a lexical suffix
 * match, not a full module resolver. Ambiguous matches are dropped.
 */
export type ImportResolver = (specifier: string) => string | null;

/**
 * Build a resolver once per repository. Looking up by base name avoids a full
 * file scan for every import on large repositories.
 */
export function createImportResolver(files: FileRecord[]): ImportResolver {
  const byBase = new Map<string, string[]>();
  for (const file of files) {
    const target = normalizeTarget(file.relPath);
    const base = target.split("/").pop() ?? target;
    const list = byBase.get(base) ?? [];
    list.push(file.relPath);
    byBase.set(base, list);
  }

  const resolve = (specifier: string): string | null => {
    const normalized = normalizeSpecifier(specifier);
    if (!normalized) return null;
    const base = normalized.split("/").pop() ?? normalized;
    const candidates = (byBase.get(base) ?? []).filter((relPath) => {
      const target = normalizeTarget(relPath);
      return target === normalized || target.endsWith(`/${normalized}`);
    });
    if (candidates.length > 0) {
      return candidates.sort((a, b) => a.length - b.length || a.localeCompare(b))[0] ?? null;
    }
    // Python imports use dots: app.services.user_service -> app/services/user_service.
    if (!normalized.includes("/") && normalized.includes(".")) {
      return resolve(normalized.replace(/\./g, "/"));
    }
    return null;
  };
  return resolve;
}

export function resolveRepositoryImport(specifier: string, files: FileRecord[]): string | null {
  return createImportResolver(files)(specifier);
}

export interface ImportGraphEntry {
  imports: string[];
  importedBy: string[];
}

export type ImportGraph = Map<string, ImportGraphEntry>;

export function buildImportGraph(files: FileRecord[]): ImportGraph {
  const graph: ImportGraph = new Map(
    files.map((file) => [file.relPath, { imports: [], importedBy: [] }]),
  );
  const resolve = createImportResolver(files);
  for (const file of files) {
    const entry = graph.get(file.relPath);
    if (!entry) continue;
    for (const specifier of file.imports) {
      const target = resolve(specifier);
      if (!target || target === file.relPath) continue;
      if (!entry.imports.includes(target)) entry.imports.push(target);
      const targetEntry = graph.get(target);
      if (targetEntry && !targetEntry.importedBy.includes(file.relPath)) {
        targetEntry.importedBy.push(file.relPath);
      }
    }
  }
  for (const entry of graph.values()) {
    entry.imports.sort();
    entry.importedBy.sort();
  }
  return graph;
}
