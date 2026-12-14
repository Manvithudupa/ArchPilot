import { basename } from "node:path";
import type { ArchPilotConfig } from "../config/config.js";
import { detectConventions } from "../rules/conventions.js";
import type {
  DirectoryInfo,
  FileRecord,
  LayerInfo,
  ProjectSummary,
  RiskArea,
  ScanStats,
  GitSummary,
} from "../types.js";
import type { ProjectDetection } from "../parsers/project.js";
import { isSupportedSource, sourceBaseName } from "../parsers/language.js";
import { uniqueSorted } from "../utils/text.js";
import { VERSION } from "../version.js";

const LANGUAGE_NAMES: Record<string, string> = {
  typescript: "TypeScript",
  javascript: "JavaScript",
  python: "Python",
  go: "Go",
  json: "JSON",
  markdown: "Markdown",
  yaml: "YAML",
  toml: "TOML",
  sql: "SQL",
  shell: "Shell",
  style: "CSS",
  html: "HTML",
  ruby: "Ruby",
  rust: "Rust",
  java: "Java",
  other: "Other",
};

export function displayLanguage(language: string): string {
  return LANGUAGE_NAMES[language] ?? language;
}

function buildTopDirectories(files: FileRecord[]): DirectoryInfo[] {
  const groups = new Map<string, FileRecord[]>();
  for (const file of files) {
    const parts = file.relPath.split("/");
    const name = parts.length > 1 ? (parts[0] ?? "(root)") : "(root)";
    const group = groups.get(name) ?? [];
    group.push(file);
    groups.set(name, group);
  }
  return [...groups.entries()]
    .map(([name, group]) => ({
      name,
      fileCount: group.length,
      languages: uniqueSorted(group.map((file) => displayLanguage(file.language))),
      roles: uniqueSorted(group.map((file) => file.role)),
    }))
    .sort((a, b) => b.fileCount - a.fileCount || a.name.localeCompare(b.name));
}

function createLayer(name: string, description: string, paths: string[]): LayerInfo | null {
  const unique = [...new Set(paths)].sort().slice(0, 10);
  return unique.length > 0 ? { name, description, paths: unique } : null;
}

function buildLayers(files: FileRecord[]): LayerInfo[] {
  const byRole = (role: string): string[] =>
    files.filter((file) => file.role === role).map((file) => file.relPath);
  const shared = files
    .filter((file) => /(?:^|\/)(?:lib|utils?|helpers?|shared)\//.test(file.relPath))
    .map((file) => file.relPath);
  const layers = [
    createLayer("API / routes", "HTTP route handlers and controllers", byRole("route")),
    createLayer("Services / domain logic", "Business logic and service modules", byRole("service")),
    createLayer(
      "Data models and persistence",
      "Models, schemas, and migration-related files",
      byRole("model"),
    ),
    createLayer("UI components", "Reusable UI and view components", byRole("component")),
    createLayer("Shared utilities", "Shared helpers and library code", shared),
    createLayer("Tests", "Automated test files", byRole("test")),
    createLayer("Configuration and manifests", "Build, dependency, and repository configuration", [
      ...byRole("config"),
      ...byRole("manifest"),
    ]),
  ].filter((layer): layer is LayerInfo => layer !== null);
  return layers;
}

function entryPointScore(relPath: string): number {
  const lower = relPath.toLowerCase();
  const depth = lower.split("/").length - 1;
  if (/(?:^|\/)main\.go$/.test(lower)) return 10;
  if (/(?:^|\/)cmd\/[^/]+\/main\.go$/.test(lower)) return 15;
  if (/(?:^|\/)(?:main|server|app)\.py$/.test(lower)) return 20;
  if (/(?:^|\/)manage\.py$/.test(lower)) return 25;
  if (/(?:^|\/)(?:server|main|app|index|cli)\.[cm]?[jt]sx?$/.test(lower)) {
    return 30 + depth * 5;
  }
  if (/(?:^|\/)app\/(?:page|layout)\.tsx$/.test(lower)) return 35;
  if (/(?:^|\/)pages\/_app\.[jt]sx?$/.test(lower)) return 36;
  if (/(?:^|\/)(?:__main__|wsgi|asgi)\.py$/.test(lower)) return 40;
  return 100;
}

function buildEntryPoints(files: FileRecord[]): string[] {
  return files
    .filter((file) => !file.isTest && entryPointScore(file.relPath) < 100)
    .sort(
      (a, b) =>
        entryPointScore(a.relPath) - entryPointScore(b.relPath) ||
        a.relPath.localeCompare(b.relPath),
    )
    .map((file) => file.relPath)
    .slice(0, 8);
}

const RISK_GROUPS: { label: string; pattern: RegExp }[] = [
  {
    label: "Authentication and permissions",
    pattern:
      /(?:^|[\\/._-])(?:auth|authentication|permissions?|rbac|oauth|session|login|security)(?:[\\/._-]|$)/i,
  },
  {
    label: "Payments and billing",
    pattern: /(?:payment|payments|billing|invoice|checkout|subscription|stripe)/i,
  },
  {
    label: "Email and notifications",
    pattern: /(?:email|emails|mail|notification|notifications|sms)/i,
  },
  {
    label: "Database migrations",
    pattern: /(?:^|\/)migrations?\//i,
  },
  {
    label: "Data models and schemas",
    pattern: /(?:^|\/)(?:models?|schemas?|prisma|entities)\//i,
  },
  {
    label: "Database access",
    pattern: /(?:database|repositories|repository|\.db|db\/)/i,
  },
  {
    label: "Deployment and CI",
    pattern: /(?:^|\/)(?:\.github\/workflows|deploy|deployment|infra|docker|terraform|k8s)\//i,
  },
  {
    label: "Configuration",
    pattern: /(?:^|\/)(?:config|configuration)\//i,
  },
];

function buildRiskAreas(files: FileRecord[]): RiskArea[] {
  const areas: RiskArea[] = [];
  for (const group of RISK_GROUPS) {
    const paths = files
      .filter((file) => group.pattern.test(file.relPath))
      .map((file) => file.relPath)
      .sort()
      .slice(0, 6);
    if (paths.length > 0) areas.push({ label: group.label, paths });
  }
  return areas;
}

function buildHighRiskPaths(files: FileRecord[]): string[] {
  const matches = files
    .filter((file) => {
      const lower = file.relPath.toLowerCase();
      return (
        RISK_GROUPS.some((group) => group.pattern.test(file.relPath)) ||
        /(?:^|\/)(?:migrations?|prisma)\//.test(lower) ||
        /(?:^|\/)(?:package\.json|tsconfig\.json|go\.mod|pyproject\.toml|docker-compose\.ya?ml|agents\.md|claude\.md)$/.test(
          lower,
        ) ||
        /(?:^|\/)(?:\.github\/workflows)\//.test(lower)
      );
    })
    .map((file) => file.relPath);
  return uniqueSorted(matches).slice(0, 30);
}

function buildUnknowns(files: FileRecord[], stats: ScanStats, project: ProjectDetection): string[] {
  const unknowns: string[] = [];
  if (files.filter((file) => file.isTest).length === 0) {
    unknowns.push("No automated test files were detected.");
  }
  if (files.every((file) => !isSupportedSource(file.language))) {
    unknowns.push("No supported source files were detected. Only file statistics are available.");
  }
  if (stats.unsupported > 0) {
    unknowns.push(`${stats.unsupported} files use unsupported languages and were not parsed.`);
  }
  if (files.filter((file) => file.parseError).length > 0) {
    unknowns.push(
      `${files.filter((file) => file.parseError).length} files could not be parsed; their symbols are incomplete.`,
    );
  }
  if (project.packageManager === null && project.manifests.length === 0) {
    unknowns.push("No supported package manifest was detected.");
  }
  if (project.frameworks.length === 0) {
    unknowns.push("No framework was detected from manifests or configuration files.");
  }
  if (buildEntryPoints(files).length === 0 && files.length > 0) {
    unknowns.push("Entry points could not be identified from file names.");
  }
  unknowns.push(
    "Architecture is inferred from paths, manifests, and imports; runtime behavior is not verified.",
  );
  return unknowns.slice(0, 10);
}

export interface BuildSummaryInput {
  root: string;
  files: FileRecord[];
  scanStats: ScanStats;
  project: ProjectDetection;
  git: GitSummary;
  existingAgentFiles: string[];
  generatedAt: string;
  config: ArchPilotConfig;
}

export function buildProjectSummary(input: BuildSummaryInput): ProjectSummary {
  const { files, project } = input;
  const sourceFiles = files.filter((file) => isSupportedSource(file.language));
  const testFiles = files.filter((file) => file.isTest);
  const languageCounts = new Map<string, number>();
  for (const file of sourceFiles) {
    if (file.isTest) continue;
    languageCounts.set(file.language, (languageCounts.get(file.language) ?? 0) + 1);
  }

  const conventions = detectConventions(files, project, input.existingAgentFiles);
  const architectureLayers = buildLayers(files);
  const riskAreas = buildRiskAreas(files);

  return {
    schemaVersion: 1,
    generatedAt: input.generatedAt,
    archpilotVersion: VERSION,
    repositoryName: basename(input.root) || input.root,
    languages: [...languageCounts.entries()]
      .map(([language, count]) => ({ language: displayLanguage(language), count }))
      .sort((a, b) => b.count - a.count || a.language.localeCompare(b.language)),
    frameworks: project.frameworks,
    packageManager: project.packageManager,
    testFrameworks: project.testFrameworks,
    scripts: project.scripts,
    dependencies: project.dependencies,
    manifests: project.manifests,
    fileCounts: {
      indexed: files.length,
      source: sourceFiles.filter((file) => !file.isTest).length,
      tests: testFiles.length,
      unsupported: input.scanStats.unsupported,
      ignored: input.scanStats.ignoredFiles,
      tooLarge: input.scanStats.tooLarge,
      sensitive: input.scanStats.sensitive,
      parseErrors: files.filter((file) => file.parseError).length,
    },
    topDirectories: buildTopDirectories(files),
    layers: architectureLayers,
    entryPoints: buildEntryPoints(files),
    routeFiles: files
      .filter((file) => file.role === "route")
      .map((file) => file.relPath)
      .sort(),
    serviceFiles: files
      .filter((file) => file.role === "service")
      .map((file) => file.relPath)
      .sort(),
    modelFiles: files
      .filter((file) => file.role === "model")
      .map((file) => file.relPath)
      .sort(),
    componentFiles: files
      .filter((file) => file.role === "component")
      .map((file) => file.relPath)
      .sort(),
    testFiles: testFiles.map((file) => file.relPath).sort(),
    highRiskPaths: buildHighRiskPaths(files),
    riskAreas,
    existingAgentFiles: input.existingAgentFiles,
    conventions,
    unknowns: buildUnknowns(files, input.scanStats, project),
    git: input.git,
    ignoredDirectories: input.scanStats.ignoredDirectories,
  };
}

export function topRoleDirectories(files: FileRecord[], role: string): string[] {
  const dirs = files
    .filter((file) => file.role === role)
    .map((file) => {
      const parts = file.relPath.split("/");
      return parts.length > 1 ? parts.slice(0, -1).join("/") : ".";
    });
  return uniqueSorted(dirs).slice(0, 8);
}

export function filesWithBaseName(files: FileRecord[], base: string): FileRecord[] {
  return files.filter((file) => sourceBaseName(file.relPath) === base);
}
