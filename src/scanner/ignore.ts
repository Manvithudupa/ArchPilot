import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import picomatch from "picomatch";
import { DEFAULT_CONFIG, LEGACY_DIRECTORY_NAME } from "../config/config.js";
import {
  baseName,
  isConfigFile,
  isDocumentationFile,
  isManifestFile,
  isSupportedSourcePath,
} from "../parsers/language.js";
import { toPosixPath } from "../utils/text.js";

export const DEFAULT_IGNORED_DIRECTORIES = new Set([
  ".git",
  "node_modules",
  "dist",
  "build",
  "coverage",
  ".next",
  ".archpilot",
  LEGACY_DIRECTORY_NAME,
  ".turbo",
  ".cache",
  ".parcel-cache",
  ".svelte-kit",
  ".nuxt",
  ".output",
  "__pycache__",
  ".venv",
  "venv",
  ".pytest_cache",
  ".mypy_cache",
  ".ruff_cache",
  ".tox",
  "target",
  "vendor",
  ".idea",
  ".vscode",
  ".gradle",
  ".ssh",
  ".aws",
  ".gnupg",
  "out",
  "obj",
]);

const DEFAULT_IGNORED_FILES = new Set([".ds_store", "thumbs.db"]);

interface IgnorePattern {
  negated: boolean;
  matcher: (value: string) => boolean;
  directoryMatcher: (value: string) => boolean;
  raw: string;
}

function normalizePattern(raw: string): string {
  let pattern = raw.trim().replace(/\\/g, "/");
  if (pattern.startsWith("./")) pattern = pattern.slice(2);
  if (pattern.startsWith("/")) pattern = pattern.slice(1);
  if (pattern.endsWith("/")) pattern += "**";
  return pattern;
}

function createPattern(raw: string): IgnorePattern | null {
  const negated = raw.trim().startsWith("!");
  const body = negated ? raw.trim().slice(1) : raw;
  const pattern = normalizePattern(body);
  if (!pattern || pattern.startsWith("#")) return null;

  const anchored = pattern.includes("/");
  const matcher = picomatch(pattern, { dot: true, basename: !anchored });
  const directoryBase = pattern.endsWith("/**") ? pattern.slice(0, -3) : pattern;
  const directoryMatcher = picomatch(directoryBase, { dot: true, basename: !anchored });
  return { negated, matcher, directoryMatcher, raw: pattern };
}

function readIgnoreFile(path: string): string[] {
  if (!existsSync(path)) return [];
  try {
    return readFileSync(path, "utf8")
      .replace(/^\uFEFF/, "")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && !line.startsWith("#"));
  } catch {
    return [];
  }
}

export interface IgnoreMatcher {
  isIgnored(relPath: string, isDir: boolean): boolean;
  hasNegations: boolean;
  patterns: string[];
}

export function createIgnoreMatcher(root: string, configIgnore: string[] = []): IgnoreMatcher {
  const rawPatterns = [
    ...readIgnoreFile(join(root, ".gitignore")),
    ...readIgnoreFile(join(root, ".archpilotignore")),
    ...configIgnore,
  ];
  const patterns = rawPatterns
    .map(createPattern)
    .filter((pattern): pattern is IgnorePattern => pattern !== null);

  return {
    isIgnored(relPath: string, isDir: boolean): boolean {
      const normalized = toPosixPath(relPath).replace(/^\.\//, "");
      const name = baseName(normalized).toLowerCase();
      if (DEFAULT_IGNORED_FILES.has(name)) return true;
      let ignored = false;
      for (const pattern of patterns) {
        const matches = isDir
          ? pattern.matcher(normalized) ||
            pattern.matcher(`${normalized}/`) ||
            pattern.directoryMatcher(normalized)
          : pattern.matcher(normalized);
        if (matches) ignored = !pattern.negated;
      }
      return ignored;
    },
    hasNegations: patterns.some((pattern) => pattern.negated),
    patterns: patterns.map((pattern) => `${pattern.negated ? "!" : ""}${pattern.raw}`),
  };
}

const ALWAYS_INDEXED_BASENAMES = new Set([
  "package.json",
  "tsconfig.json",
  "jsconfig.json",
  "pyproject.toml",
  "requirements.txt",
  "setup.py",
  "setup.cfg",
  "pipfile",
  "go.mod",
  "readme.md",
  "agents.md",
  "claude.md",
  "gemini.md",
  "contributing.md",
  "makefile",
  "dockerfile",
  "nest-cli.json",
  "manage.py",
  ".cursorrules",
  ".windsurfrules",
  ".github/copilot-instructions.md",
]);

export function isAlwaysIndexed(relPath: string): boolean {
  const lower = relPath.toLowerCase();
  const name = baseName(lower);
  if (/(?:^|\/)(?:migrations?|db\/migrate)\/[^/]+\.sql$/.test(lower)) return true;
  if (ALWAYS_INDEXED_BASENAMES.has(lower) || ALWAYS_INDEXED_BASENAMES.has(name)) {
    return true;
  }
  if (isConfigFile(relPath)) return true;
  if (isManifestFile(relPath)) return true;
  if (lower.startsWith("docs/") && (lower.endsWith(".md") || lower.endsWith(".mdx"))) return true;
  if (lower.startsWith(".cursor/rules/")) return true;
  // Root-level source files are likely entry points (main.go, index.ts, app.py).
  if (!lower.includes("/") && isSupportedSourcePath(lower)) return true;
  return false;
}

export function isIndexCandidate(relPath: string): boolean {
  return (
    isAlwaysIndexed(relPath) ||
    isSupportedSourcePath(relPath) ||
    isDocumentationFile(relPath) ||
    isConfigFile(relPath) ||
    isManifestFile(relPath)
  );
}

export function matchesInclude(relPath: string, includePatterns: string[]): boolean {
  const normalized = toPosixPath(relPath);
  return includePatterns.some((pattern) => {
    const normalizedPattern = normalizePattern(pattern);
    return picomatch(normalizedPattern, { dot: true })(normalized);
  });
}

export function effectiveIgnorePatterns(configIgnore: string[]): string[] {
  return [...DEFAULT_CONFIG.ignore, ...configIgnore];
}
