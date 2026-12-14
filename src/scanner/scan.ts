import { existsSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import type { ArchPilotConfig } from "../config/config.js";
import {
  detectLanguage,
  extensionOf,
  isSupportedSource,
  isSupportedSourcePath,
  isTextLanguage,
} from "../parsers/language.js";
import { isSecretFileName } from "../security/redact.js";
import type { ScanResult, ScanStats, ScannedFile } from "../types.js";
import { toPosixPath } from "../utils/text.js";
import {
  DEFAULT_IGNORED_DIRECTORIES,
  createIgnoreMatcher,
  isAlwaysIndexed,
  isIndexCandidate,
  matchesInclude,
} from "./ignore.js";

export interface WalkOptions {
  forceIncludeAll?: boolean;
}

const UNSUPPORTED_CODE_EXTENSIONS = new Set([
  ".rb",
  ".rs",
  ".java",
  ".kt",
  ".kts",
  ".swift",
  ".cs",
  ".c",
  ".h",
  ".cpp",
  ".hpp",
  ".php",
  ".scala",
  ".clj",
  ".ex",
  ".exs",
  ".dart",
  ".lua",
  ".pl",
  ".r",
  ".hs",
  ".jl",
  ".zig",
  ".vue",
  ".svelte",
]);

/**
 * Walk the repository one directory at a time. File contents are not read here,
 * so memory use stays proportional to file metadata, not repository size.
 */
export function walkRepository(
  root: string,
  config: ArchPilotConfig,
  options: WalkOptions = {},
): ScanResult {
  const absoluteRoot = resolve(root);
  const matcher = createIgnoreMatcher(absoluteRoot, config.ignore);
  const maxBytes = config.maxFileSizeKb * 1024;
  const files: ScannedFile[] = [];
  const notes: string[] = [];
  const ignoredDirectories = new Set<string>();
  const stats: ScanStats = {
    filesConsidered: 0,
    filesScanned: 0,
    ignoredFiles: 0,
    ignoredDirectories: [],
    tooLarge: 0,
    sensitive: 0,
    unsupported: 0,
    symlinks: 0,
  };

  const stack: string[] = [""];
  while (stack.length > 0) {
    const relDir = stack.pop() ?? "";
    const absDir = relDir ? join(absoluteRoot, relDir) : absoluteRoot;
    let entries;
    try {
      entries = readdirSync(absDir, { withFileTypes: true }).sort((a, b) =>
        a.name.localeCompare(b.name),
      );
    } catch (error) {
      notes.push(`Cannot read directory ${relDir || "."}: ${(error as Error).message}`);
      continue;
    }

    for (const entry of entries) {
      const relPath = toPosixPath(relDir ? `${relDir}/${entry.name}` : entry.name);
      if (entry.isDirectory()) {
        if (DEFAULT_IGNORED_DIRECTORIES.has(entry.name)) {
          ignoredDirectories.add(relPath);
          continue;
        }
        if (matcher.isIgnored(relPath, true)) {
          // A negation can un-ignore files inside an ignored directory, so keep
          // walking when negations exist. Individual files are still filtered.
          if (!matcher.hasNegations) {
            ignoredDirectories.add(relPath);
            continue;
          }
        }
        stack.push(relPath);
        continue;
      }

      if (entry.isSymbolicLink()) {
        stats.symlinks += 1;
        continue;
      }
      if (!entry.isFile()) continue;

      if (isSecretFileName(entry.name)) {
        stats.sensitive += 1;
        continue;
      }
      if (matcher.isIgnored(relPath, false)) {
        stats.ignoredFiles += 1;
        continue;
      }

      stats.filesConsidered += 1;
      let fileStat;
      try {
        fileStat = statSync(join(absoluteRoot, relPath));
      } catch {
        notes.push(`Cannot read file metadata: ${relPath}`);
        continue;
      }

      const language = detectLanguage(relPath);
      if (!isSupportedSource(language) && !isIndexCandidate(relPath)) {
        if (UNSUPPORTED_CODE_EXTENSIONS.has(extensionOf(relPath))) stats.unsupported += 1;
        continue;
      }

      const included =
        options.forceIncludeAll === true
          ? isIndexCandidate(relPath)
          : isAlwaysIndexed(relPath) || matchesInclude(relPath, config.include);
      if (!included && !isSupportedSource(language)) continue;

      const tooLarge = fileStat.size > maxBytes;
      if (tooLarge) stats.tooLarge += 1;

      if (!included && !options.forceIncludeAll) {
        // Metadata for excluded source files is kept only to support the
        // include-pattern fallback when a repository uses an unusual layout.
        if (isSupportedSource(language) && isSupportedSourcePath(relPath)) {
          files.push({
            relPath,
            absPath: join(absoluteRoot, relPath),
            size: fileStat.size,
            mtimeMs: fileStat.mtimeMs,
            language,
            isIncluded: false,
            contentReadable: false,
          });
        }
        continue;
      }

      stats.filesScanned += 1;
      files.push({
        relPath,
        absPath: join(absoluteRoot, relPath),
        size: fileStat.size,
        mtimeMs: fileStat.mtimeMs,
        language,
        isIncluded: true,
        contentReadable: !tooLarge && isTextLanguage(language),
      });
    }
  }

  if (!existsSync(absoluteRoot)) {
    notes.push("The repository root does not exist.");
  }
  if (matcher.isIgnored(".archpilot", true)) {
    ignoredDirectories.add(".archpilot");
  }

  stats.ignoredDirectories = [...ignoredDirectories].sort().slice(0, 50);
  return { files, stats, notes };
}
