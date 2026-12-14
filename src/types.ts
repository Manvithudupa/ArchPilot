export type Language =
  | "typescript"
  | "javascript"
  | "python"
  | "go"
  | "json"
  | "markdown"
  | "yaml"
  | "toml"
  | "sql"
  | "shell"
  | "style"
  | "html"
  | "ruby"
  | "rust"
  | "java"
  | "other";

export type FileRole =
  | "source"
  | "test"
  | "route"
  | "service"
  | "model"
  | "component"
  | "config"
  | "manifest"
  | "documentation"
  | "unknown";

export interface FileRecord {
  relPath: string;
  absPath: string;
  language: Language;
  size: number;
  mtimeMs: number;
  hash: string;
  imports: string[];
  exports: string[];
  symbols: string[];
  role: FileRole;
  isTest: boolean;
  testAssociation: string[];
  flags: Record<string, boolean>;
  gitStatus: string | null;
  excerpt: string;
  parseError: boolean;
}

export interface ScannedFile {
  relPath: string;
  absPath: string;
  size: number;
  mtimeMs: number;
  language: Language;
  isIncluded: boolean;
  contentReadable: boolean;
}

export interface ScanStats {
  filesConsidered: number;
  filesScanned: number;
  ignoredFiles: number;
  ignoredDirectories: string[];
  tooLarge: number;
  sensitive: number;
  unsupported: number;
  symlinks: number;
}

export interface ScanResult {
  files: ScannedFile[];
  stats: ScanStats;
  notes: string[];
}

export interface DependencyInfo {
  name: string;
  version: string;
  dev: boolean;
  ecosystem: "node" | "python" | "go";
}

export interface EvidenceRule {
  text: string;
  evidence: string[];
}

export interface ProjectConventions {
  namingStyle: string;
  namingEvidence: string[];
  rules: EvidenceRule[];
  suggested: EvidenceRule[];
  unknowns: string[];
  commands: Record<string, string | null>;
  validationLibraries: string[];
  apiResponsePatterns: string[];
  databasePatterns: string[];
}

export interface DirectoryInfo {
  name: string;
  fileCount: number;
  languages: string[];
  roles: string[];
}

export interface LayerInfo {
  name: string;
  description: string;
  paths: string[];
}

export interface RiskArea {
  label: string;
  paths: string[];
}

export interface GitSummary {
  available: boolean;
  branch: string | null;
  recentFiles: string[];
  dirtyFiles: string[];
}

export interface ProjectSummary {
  schemaVersion: 1;
  generatedAt: string;
  archpilotVersion: string;
  repositoryName: string;
  languages: { language: string; count: number }[];
  frameworks: string[];
  packageManager: string | null;
  testFrameworks: string[];
  scripts: Record<string, string>;
  dependencies: DependencyInfo[];
  manifests: string[];
  fileCounts: {
    indexed: number;
    source: number;
    tests: number;
    unsupported: number;
    ignored: number;
    tooLarge: number;
    sensitive: number;
    parseErrors: number;
  };
  topDirectories: DirectoryInfo[];
  layers: LayerInfo[];
  entryPoints: string[];
  routeFiles: string[];
  serviceFiles: string[];
  modelFiles: string[];
  componentFiles: string[];
  testFiles: string[];
  highRiskPaths: string[];
  riskAreas: RiskArea[];
  existingAgentFiles: string[];
  conventions: ProjectConventions;
  unknowns: string[];
  git: GitSummary;
  ignoredDirectories: string[];
}

export type Confidence = "high" | "medium" | "low";

export type Relation = "direct" | "indirect";

export interface RankedFile {
  file: FileRecord;
  score: number;
  reasons: string[];
  evidence: string[];
  confidence: Confidence;
  relation: Relation;
}

export interface AgentRuleFile {
  file: string;
  rules: string[];
}
