import type { FileRole, Language } from "../types.js";

const EXTENSIONS: Record<string, Language> = {
  ".ts": "typescript",
  ".tsx": "typescript",
  ".mts": "typescript",
  ".cts": "typescript",
  ".js": "javascript",
  ".jsx": "javascript",
  ".mjs": "javascript",
  ".cjs": "javascript",
  ".py": "python",
  ".go": "go",
  ".json": "json",
  ".md": "markdown",
  ".mdx": "markdown",
  ".yaml": "yaml",
  ".yml": "yaml",
  ".toml": "toml",
  ".sql": "sql",
  ".sh": "shell",
  ".bash": "shell",
  ".css": "style",
  ".scss": "style",
  ".sass": "style",
  ".less": "style",
  ".html": "html",
  ".htm": "html",
  ".rb": "ruby",
  ".rs": "rust",
  ".java": "java",
};

const SUPPORTED_SOURCE: ReadonlySet<Language> = new Set([
  "typescript",
  "javascript",
  "python",
  "go",
]);

const TEXT_LANGUAGES: ReadonlySet<Language> = new Set([
  "typescript",
  "javascript",
  "python",
  "go",
  "json",
  "markdown",
  "yaml",
  "toml",
  "sql",
  "shell",
  "style",
  "html",
  "ruby",
  "rust",
  "java",
  "other",
]);

const MANIFEST_BASENAMES = new Set([
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "setup.py",
  "setup.cfg",
  "pipfile",
  "go.mod",
  "makefile",
  "dockerfile",
  "docker-compose.yml",
  "docker-compose.yaml",
  "compose.yml",
  "compose.yaml",
]);

const CONFIG_BASENAMES = new Set([
  "tsconfig.json",
  "jsconfig.json",
  "go.sum",
  "package-lock.json",
  "pnpm-lock.yaml",
  "yarn.lock",
  "bun.lockb",
  ".editorconfig",
  "nest-cli.json",
  ".eslintrc",
  ".eslintrc.json",
  ".eslintrc.js",
  ".eslintrc.cjs",
  ".prettierrc",
  ".prettierrc.json",
  ".prettierrc.js",
  ".prettierrc.cjs",
  "babel.config.js",
  ".babelrc",
  "vitest.config.ts",
  "vitest.config.js",
  "jest.config.ts",
  "jest.config.js",
  "vite.config.ts",
  "vite.config.js",
  "next.config.js",
  "next.config.mjs",
  "next.config.ts",
  "playwright.config.ts",
  "tailwind.config.ts",
  "tailwind.config.js",
  "postcss.config.js",
  "postcss.config.cjs",
]);

const CONFIG_PATTERNS: RegExp[] = [
  /^next\.config\./,
  /^vite\.config\./,
  /^vitest\.config\./,
  /^jest\.config\./,
  /^eslint\.config\./,
  /^\.eslintrc/,
  /^\.prettierrc/,
  /^prettier\.config\./,
  /^tsconfig.*\.json$/,
  /^docker-compose.*\.ya?ml$/,
];

const DOCUMENTATION_BASENAMES = new Set([
  "readme.md",
  "readme.markdown",
  "agents.md",
  "claude.md",
  "gemini.md",
  "contributing.md",
  "changelog.md",
  "license",
  "license.md",
  "security.md",
  "architecture.md",
  "conventions.md",
]);

const TEST_DIRS = new Set(["test", "tests", "__tests__", "spec", "specs", "e2e"]);

export function baseName(relPath: string): string {
  const parts = relPath.split("/");
  return parts[parts.length - 1] ?? relPath;
}

export function extensionOf(relPath: string): string {
  const name = baseName(relPath).toLowerCase();
  const index = name.lastIndexOf(".");
  return index <= 0 ? "" : name.slice(index);
}

export function detectLanguage(relPath: string): Language {
  const ext = extensionOf(relPath);
  if (EXTENSIONS[ext]) return EXTENSIONS[ext];
  const name = baseName(relPath).toLowerCase();
  if (name === "dockerfile" || name === "makefile") return "shell";
  return "other";
}

export function isSupportedSource(language: Language): boolean {
  return SUPPORTED_SOURCE.has(language);
}

export function isSupportedSourcePath(relPath: string): boolean {
  return isSupportedSource(detectLanguage(relPath));
}

export function isTextLanguage(language: Language): boolean {
  return TEXT_LANGUAGES.has(language);
}

export function isTestFile(relPath: string): boolean {
  const parts = relPath.split("/");
  const name = baseName(relPath).toLowerCase();
  if (parts.slice(0, -1).some((part) => TEST_DIRS.has(part.toLowerCase()))) return true;
  return (
    /\.(?:test|spec)\.[cm]?[jt]sx?$/.test(name) ||
    /^test_.+\.py$/.test(name) ||
    /_test\.py$/.test(name) ||
    /_test\.go$/.test(name) ||
    /^conftest\.py$/.test(name)
  );
}

export function isManifestFile(relPath: string): boolean {
  return MANIFEST_BASENAMES.has(baseName(relPath).toLowerCase());
}

export function isConfigFile(relPath: string): boolean {
  const name = baseName(relPath).toLowerCase();
  return CONFIG_BASENAMES.has(name) || CONFIG_PATTERNS.some((pattern) => pattern.test(name));
}

export function isDocumentationFile(relPath: string): boolean {
  const name = baseName(relPath).toLowerCase();
  return (
    DOCUMENTATION_BASENAMES.has(name) ||
    name.endsWith(".md") ||
    name.endsWith(".mdx") ||
    relPath.toLowerCase().startsWith("docs/")
  );
}

export function detectRole(relPath: string): FileRole {
  const lower = relPath.toLowerCase();
  const name = baseName(lower);
  const parts = lower.split("/");
  const segments = parts.slice(0, -1);

  if (isTestFile(relPath)) return "test";
  if (isDocumentationFile(relPath) || name.startsWith("license")) return "documentation";
  if (isManifestFile(relPath)) return "manifest";
  if (isConfigFile(relPath)) return "config";

  if (
    segments.some((segment) =>
      ["api", "routes", "route", "controllers", "handlers"].includes(segment),
    ) ||
    /(?:^|\/)route\.[cm]?[jt]sx?$/.test(lower) ||
    /\.(?:controller|router)\.[cm]?[jt]sx?$/.test(name) ||
    /(?:^|\/)pages\/api\//.test(lower)
  ) {
    return "route";
  }

  if (
    segments.some((segment) =>
      ["services", "service", "use-cases", "usecases"].includes(segment),
    ) ||
    /(?:^|[.-])service\.[cm]?[jt]sx?$/.test(name) ||
    /_service\.py$/.test(name)
  ) {
    return "service";
  }

  if (
    segments.some((segment) =>
      ["models", "model", "entities", "schemas", "schema"].includes(segment),
    ) ||
    /(?:^|[.-])model\.[cm]?[jt]sx?$/.test(name) ||
    name === "schema.prisma" ||
    /_model\.py$/.test(name)
  ) {
    return "model";
  }

  if (
    segments.some((segment) => ["components", "component", "ui", "widgets"].includes(segment)) ||
    /\.(?:tsx|jsx)$/.test(name)
  ) {
    return "component";
  }

  if (segments.some((segment) => ["prisma", "migrations"].includes(segment))) return "model";
  if (name === "manage.py" || name.includes(".config.") || name.endsWith(".config.mjs"))
    return "config";

  return isSupportedSourcePath(relPath) ? "source" : "unknown";
}

export function testBaseName(relPath: string): string {
  return baseName(relPath)
    .replace(/\.(?:test|spec)\.[cm]?[jt]sx?$/i, "")
    .replace(/^test_/i, "")
    .replace(/_test\.py$/i, "")
    .replace(/_test\.go$/i, "")
    .replace(/^conftest$/i, "conftest")
    .replace(/\.(?:py|go|[cm]?[jt]sx?)$/i, "");
}

export function sourceBaseName(relPath: string): string {
  return baseName(relPath).replace(/\.[^.]+$/, "");
}
