import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { archpilotPaths } from "../config/config.js";
import type { ContextSnapshot } from "../context/analysis.js";
import { redactText } from "../security/redact.js";
import { sha256 } from "../utils/text.js";
import { slugify } from "../utils/slug.js";
import { VERSION } from "../version.js";

export type FeedbackKind = "helpful" | "not-helpful" | "wrong-files" | "missing-files";

export interface FeedbackSelection {
  path: string;
  confidence: string;
  relation: string;
}

export interface FeedbackEvent {
  schemaVersion: 1;
  at: string;
  commandVersion: string;
  task: string;
  category: string | null;
  helpful: boolean;
  reason: "wrong-files" | "missing-files" | null;
  domain: string | null;
  selected: FeedbackSelection[];
  contextGeneratedAt: string | null;
  contextAgeMs: number | null;
}

export interface FeedbackExportEvent {
  at: string;
  commandVersion: string;
  taskCategory: string | null;
  helpful: boolean;
  reason: string | null;
  selectedFiles: string[];
  confidenceLevels: string[];
  domain: string | null;
  contextAgeMs: number | null;
}

export interface FeedbackExport {
  schemaVersion: 1;
  exportedAt: string;
  archpilotVersion: string;
  privacy: string;
  events: FeedbackExportEvent[];
}

function feedbackPath(root: string): string {
  return archpilotPaths(root).feedback;
}

export function readFeedback(root: string): FeedbackEvent[] {
  const path = feedbackPath(root);
  if (!existsSync(path)) return [];
  const events: FeedbackEvent[] = [];
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const parsed = JSON.parse(line) as FeedbackEvent;
      if (parsed.schemaVersion === 1 && typeof parsed.helpful === "boolean") events.push(parsed);
    } catch {
      // A malformed local line must not block later feedback.
    }
  }
  return events;
}

export function appendFeedback(root: string, event: FeedbackEvent): string {
  const path = feedbackPath(root);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(event)}\n`, { encoding: "utf8", flag: "a" });
  return path;
}

export function latestContextSnapshot(root: string): ContextSnapshot | null {
  const directory = archpilotPaths(root).generatedDir;
  if (!existsSync(directory)) return null;
  const candidates = readdirSync(directory)
    .filter((name) => /^context-.+\.json$/.test(name))
    .map((name) => join(directory, name))
    .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
  for (const path of candidates) {
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as ContextSnapshot;
      if (parsed.schemaVersion === 1 && Array.isArray(parsed.readFirst)) return parsed;
    } catch {
      // Try the next snapshot.
    }
  }
  return null;
}

export function snapshotForTask(root: string, task: string): ContextSnapshot | null {
  const directory = archpilotPaths(root).generatedDir;
  if (!existsSync(directory)) return null;
  const path = join(directory, `context-${slugify(task)}.json`);
  if (!existsSync(path)) return null;
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as ContextSnapshot;
    return parsed.schemaVersion === 1 ? parsed : null;
  } catch {
    return null;
  }
}

export function createFeedbackEvent(
  kind: FeedbackKind,
  snapshot: ContextSnapshot,
  category?: string,
): FeedbackEvent {
  const selected = [...snapshot.readFirst, ...snapshot.review].map((entry) => ({
    path: entry.path,
    confidence: entry.confidence,
    relation: entry.relation,
  }));
  const generatedAt = snapshot.generatedAt ? Date.parse(snapshot.generatedAt) : Number.NaN;
  return {
    schemaVersion: 1,
    at: new Date().toISOString(),
    commandVersion: VERSION,
    task: redactText(snapshot.task).slice(0, 500),
    category: category ? redactText(category).slice(0, 80) : null,
    helpful: kind === "helpful",
    reason:
      kind === "wrong-files" ? "wrong-files" : kind === "missing-files" ? "missing-files" : null,
    domain: snapshot.likelyDomain?.id ?? null,
    selected,
    contextGeneratedAt: snapshot.generatedAt ?? null,
    contextAgeMs: Number.isFinite(generatedAt) ? Math.max(0, Date.now() - generatedAt) : null,
  };
}

function hashPath(path: string): string {
  return `sha256:${sha256(path).slice(0, 16)}`;
}

export function buildFeedbackExport(
  events: FeedbackEvent[],
  options: { includePaths?: boolean } = {},
): FeedbackExport {
  return {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    archpilotVersion: VERSION,
    privacy:
      "No source code, file contents, secrets, or raw task text are included. File paths are hashed unless --include-paths is set.",
    events: events.map((event) => ({
      at: event.at,
      commandVersion: event.commandVersion,
      taskCategory: event.category,
      helpful: event.helpful,
      reason: event.reason,
      selectedFiles: event.selected.map((entry) =>
        options.includePaths ? entry.path : hashPath(entry.path),
      ),
      confidenceLevels: event.selected.map((entry) => entry.confidence),
      domain: event.domain,
      contextAgeMs: event.contextAgeMs,
    })),
  };
}

export function writeFeedbackExport(root: string, data: FeedbackExport): string {
  const path = archpilotPaths(root).feedbackExport;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, `${JSON.stringify(data, null, 2)}\n`, "utf8");
  return path;
}
