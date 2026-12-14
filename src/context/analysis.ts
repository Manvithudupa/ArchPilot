import { join } from "node:path";
import type { ArchPilotConfig } from "../config/config.js";
import { archpilotPaths } from "../config/config.js";
import { findRelatedTests, rankFiles } from "../ranking/rank.js";
import { buildImportGraph } from "../ranking/imports.js";
import { detectDomainClusters, selectLikelyDomain } from "../ranking/domains.js";
import { selectRelevantFiles, type FileSelection } from "../ranking/select.js";
import { tokenizeTask, type TaskTerms } from "../ranking/tokenize.js";
import { readAgentRules } from "../rules/agentFiles.js";
import type {
  AgentRuleFile,
  Confidence,
  DomainCluster,
  FileRecord,
  ProjectSummary,
  RankedFile,
  RiskArea,
  TaskInterpretation,
} from "../types.js";
import { redactText } from "../security/redact.js";
import { uniqueSorted } from "../utils/text.js";
import {
  selectProtectedFiles,
  verificationCommands,
  type OpenedProject,
} from "../commands/shared.js";
import { buildImplementationSequence, buildReusePatterns, selectRiskAreas } from "./signals.js";
import { interpretTask } from "../task/interpret.js";

export interface TaskContextOptions {
  maxFiles: number;
  includeLowConfidence?: boolean;
}

export interface ContextFileResult {
  path: string;
  role: string;
  score: number;
  confidence: Confidence;
  relation: "direct" | "indirect";
  domain: string | null;
  reasons: string[];
  evidence: string[];
  matchedTerms: string[];
  relatedTests: string[];
  imports: string[];
  importedBy: string[];
}

export interface RelatedTestResult {
  path: string;
  reason: string;
}

export interface TaskContextAnalysis {
  task: string;
  config: ArchPilotConfig;
  summary: ProjectSummary;
  files: FileRecord[];
  terms: TaskTerms;
  interpretation: TaskInterpretation;
  clusters: DomainCluster[];
  likelyDomain: DomainCluster | null;
  ranked: RankedFile[];
  selection: FileSelection;
  relatedTests: RelatedTestResult[];
  riskAreas: RiskArea[];
  agentRules: AgentRuleFile[];
  protectedFiles: string[];
  verification: string[];
  reusePatterns: string[];
  sequence: string[];
  maxFiles: number;
}

export interface ContextSnapshot {
  schemaVersion: 1;
  task: string;
  generatedAt: string;
  archpilotVersion: string;
  interpretation: TaskInterpretation;
  likelyDomain: {
    id: string;
    label: string;
    confidence: Confidence;
    evidence: { path: string; reason: string }[];
  } | null;
  readFirst: ContextFileResult[];
  review: ContextFileResult[];
  unrelatedCount: number;
  relatedTests: string[];
  riskAreas: string[];
  verification: string[];
  budget: {
    maxFiles: number;
    selected: number;
    excludedLowConfidence: number;
  };
}

export function toContextFile(entry: RankedFile): ContextFileResult {
  return {
    path: entry.file.relPath,
    role: entry.file.role,
    score: Math.round(entry.score * 100) / 100,
    confidence: entry.confidence,
    relation: entry.relation,
    domain: entry.domain,
    reasons: entry.reasons,
    evidence: entry.evidence,
    matchedTerms: entry.matchedTerms,
    relatedTests: entry.relatedTests,
    imports: entry.resolvedImports,
    importedBy: entry.importedBy,
  };
}

/**
 * Build a task analysis without writing files or printing output.
 */
export function buildTaskContext(
  project: OpenedProject,
  task: string,
  options: TaskContextOptions,
): TaskContextAnalysis {
  const interpretation = interpretTask(task);
  const terms = tokenizeTask(task);
  const clusters = detectDomainClusters(project.files);
  const likelyDomain = selectLikelyDomain(interpretation, clusters);
  const importGraph = buildImportGraph(project.files);
  const ranked = rankFiles(project.files, terms, {
    recentFiles: project.summary.git.recentFiles,
    frameworks: project.summary.frameworks,
    minRelevanceScore: project.config.ranking.minRelevanceScore,
    interpretation,
    domain: likelyDomain,
    domainClusters: clusters,
    importGraph,
  });
  const selection = selectRelevantFiles(ranked, {
    maxFiles: options.maxFiles,
    minScore: project.config.ranking.minRelevanceScore,
    includeLowConfidence: options.includeLowConfidence === true,
  });
  const related = findRelatedTests(
    selection.selected.map((entry) => entry.file),
    project.files,
    terms,
    {
      recentFiles: project.summary.git.recentFiles,
      interpretation,
      domain: likelyDomain,
      domainClusters: clusters,
      importGraph,
    },
  );
  const riskAreas = selectRiskAreas(project.summary, terms, selection.selected);
  const agentRules = readAgentRules(project.root, project.summary.existingAgentFiles);
  const protectedFiles = selectProtectedFiles(project.summary, project.files);
  const verification = verificationCommands(project.summary);
  const reusePatterns = buildReusePatterns(project.summary, project.files, terms);
  const sequence = buildImplementationSequence(project.summary, selection.selected);

  return {
    task,
    config: project.config,
    summary: project.summary,
    files: project.files,
    terms,
    interpretation,
    clusters,
    likelyDomain,
    ranked,
    selection,
    relatedTests: related.files.map((file) => ({
      path: file.relPath,
      reason: related.reasons.get(file.relPath) ?? "related test",
    })),
    riskAreas,
    agentRules,
    protectedFiles,
    verification,
    reusePatterns,
    sequence,
    maxFiles: options.maxFiles,
  };
}

export function buildSnapshot(analysis: TaskContextAnalysis): ContextSnapshot {
  return {
    schemaVersion: 1,
    task: redactText(analysis.task),
    generatedAt: new Date().toISOString(),
    archpilotVersion: analysis.summary.archpilotVersion,
    interpretation: analysis.interpretation,
    likelyDomain: analysis.likelyDomain
      ? {
          id: analysis.likelyDomain.id,
          label: analysis.likelyDomain.label,
          confidence: analysis.likelyDomain.confidence,
          evidence: analysis.likelyDomain.evidence,
        }
      : null,
    readFirst: analysis.selection.readFirst.map(toContextFile),
    review: analysis.selection.possibleFiles.map(toContextFile),
    unrelatedCount: analysis.selection.unrelated.length,
    relatedTests: analysis.relatedTests.map((entry) => entry.path),
    riskAreas: analysis.riskAreas.map((area) => area.label),
    verification: analysis.verification,
    budget: {
      maxFiles: analysis.selection.budget,
      selected: analysis.selection.selected.length,
      excludedLowConfidence: analysis.selection.excludedLowConfidence,
    },
  };
}

export function contextSlugFile(root: string, slug: string, extension: "md" | "json"): string {
  return join(archpilotPaths(root).generatedDir, `context-${slug}.${extension}`);
}

export function readinessFile(root: string, slug: string): string {
  return join(archpilotPaths(root).generatedDir, `readiness-${slug}.md`);
}

export function contextDiffFile(root: string, slug: string): string {
  return join(archpilotPaths(root).generatedDir, `context-diff-${slug}.md`);
}

export function missingInformation(analysis: TaskContextAnalysis): string[] {
  const missing: string[] = [];
  if (analysis.selection.readFirst.length === 0) {
    missing.push("No file has strong, task-specific evidence.");
  }
  if (!analysis.likelyDomain) {
    missing.push("No evidence-backed domain cluster matches the task.");
  }
  if (analysis.relatedTests.length === 0) {
    missing.push("No directly related test file was found.");
  }
  if (!analysis.summary.conventions.commands.test) {
    missing.push("No test command was detected in the repository.");
  }
  if (analysis.summary.conventions.rules.length === 0) {
    missing.push("No repository rules with evidence were detected.");
  }
  const lower = analysis.task.toLowerCase();
  if (/\boauth\b/i.test(lower)) {
    const configFiles = analysis.selection.readFirst.filter(
      (entry) =>
        entry.file.role === "config" ||
        /(?:^|\/)(?:config|providers?)(?:\/|\.|$)/i.test(entry.file.relPath),
    );
    if (configFiles.length === 0) {
      missing.push("OAuth provider configuration was not detected in the read-first files.");
    }
  }
  if (/\bmigrat(?:e|ion)\b/i.test(lower) && analysis.relatedTests.length === 0) {
    missing.push("No migration test or database check was found.");
  }
  if (/\b(?:permission|rbac|role)\b/i.test(lower) && analysis.relatedTests.length === 0) {
    missing.push("No permission or authorization test was found.");
  }
  missing.push(...analysis.interpretation.ambiguity);
  return uniqueSorted([...new Set(missing)]).slice(0, 8);
}

export function unansweredQuestions(analysis: TaskContextAnalysis): string[] {
  const questions: string[] = [];
  if (analysis.interpretation.ambiguity.length > 0) {
    questions.push(...analysis.interpretation.ambiguity);
  }
  if (analysis.selection.review.length > 0) {
    questions.push(
      "Are any review-only files actually part of this change? ArchPilot marked them low confidence.",
    );
  }
  if (analysis.relatedTests.length === 0) {
    questions.push("Which test should prove the new behavior? No related test was found.");
  }
  if (analysis.likelyDomain?.confidence === "low") {
    questions.push("Is the likely domain correct? The repository evidence is weak.");
  }
  return [...new Set(questions)].slice(0, 6);
}
