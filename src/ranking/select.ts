import type { RankedFile } from "../types.js";

export interface SelectRelevantOptions {
  maxFiles: number;
  minScore: number;
  includeLowConfidence?: boolean;
}

export interface FileSelection {
  /** Strong, task-specific files to read first. */
  readFirst: RankedFile[];
  /** Weak or indirect candidates for manual review. */
  review: RankedFile[];
  /** Files with no task-specific evidence. These are counts and examples only. */
  unrelated: RankedFile[];
  /** Backward-compatible selected list: read-first, plus review when requested. */
  selected: RankedFile[];
  /** Review candidates. Kept separate from selected even when low confidence is included. */
  possibleFiles: RankedFile[];
  noStrongMatches: boolean;
  minScore: number;
  budget: number;
  excludedLowConfidence: number;
  note?: string;
}

/**
 * Select files without padding. A file is relevant only when it has positive,
 * task-specific evidence, reaches the threshold, and is not low confidence.
 */
export function selectRelevantFiles(
  ranked: RankedFile[],
  options: SelectRelevantOptions,
): FileSelection {
  const candidates = ranked
    .filter((entry) => !entry.file.isTest && entry.score > 0 && entry.reasons.length > 0)
    .sort((a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath));

  const hasPathEvidence = (entry: RankedFile): boolean =>
    entry.evidence.some((value) => value.startsWith("path:") || value.startsWith("file:"));
  const readFirst = candidates
    .filter(
      (entry) =>
        entry.specificEvidence &&
        entry.score >= options.minScore &&
        entry.confidence !== "low" &&
        (hasPathEvidence(entry) || entry.relation === "indirect"),
    )
    .slice(0, options.maxFiles);
  const readPaths = new Set(readFirst.map((entry) => entry.file.relPath));
  const reviewAll = candidates.filter(
    (entry) =>
      !readPaths.has(entry.file.relPath) &&
      entry.specificEvidence &&
      (entry.score < options.minScore ||
        entry.confidence === "low" ||
        entry.relation === "indirect"),
  );
  const remaining = Math.max(0, options.maxFiles - readFirst.length);
  const review = reviewAll
    .slice(0, remaining)
    .map((entry) => ({ ...entry, confidence: "low" as const }));

  const reviewPaths = new Set(review.map((entry) => entry.file.relPath));
  const unrelated = ranked
    .filter(
      (entry) =>
        !entry.file.isTest &&
        !readPaths.has(entry.file.relPath) &&
        !reviewPaths.has(entry.file.relPath),
    )
    .sort((a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath));

  const selected = options.includeLowConfidence
    ? [...readFirst, ...review.map((entry) => ({ ...entry, confidence: "low" as const }))]
    : readFirst;
  const excludedLowConfidence = Math.max(0, reviewAll.length - review.length);
  const noStrongMatches = readFirst.length === 0;

  let note: string | undefined;
  if (noStrongMatches && options.includeLowConfidence && review.length > 0) {
    note = `No strongly relevant files were found. ${review.length} weak candidates are included because --include-low-confidence was set. They remain low confidence. Inspect the repository manually before you rely on them.`;
  } else if (noStrongMatches) {
    note =
      review.length > 0
        ? `No strongly relevant files were found. ${review.length} weak candidates are shown for review only. Inspect the repository manually, or use --include-low-confidence to add them to the selected list.`
        : "No strongly relevant files were found. No file had task-specific evidence. Inspect the repository manually or describe the task with more specific names.";
  } else if (options.includeLowConfidence && review.length > 0) {
    note =
      "Review candidates are included in the selected list because --include-low-confidence was set. They remain low confidence.";
  } else if (excludedLowConfidence > 0) {
    note = `${excludedLowConfidence} low-confidence candidates were kept out of the context budget. Use --include-low-confidence to add them.`;
  }

  return {
    readFirst,
    review,
    unrelated,
    selected,
    possibleFiles: review,
    noStrongMatches,
    minScore: options.minScore,
    budget: options.maxFiles,
    excludedLowConfidence,
    ...(note ? { note } : {}),
  };
}

/**
 * Explain why a file was not selected. Used by --show-excluded output.
 */
export function whyUnrelated(entry: RankedFile, minScore: number): string {
  if (entry.score === 0) return "no task-specific evidence";
  if (!entry.specificEvidence) {
    return "generic or role terms only; no matching domain evidence";
  }
  if (entry.score < minScore)
    return `score ${Math.round(entry.score * 100) / 100} is below ${minScore}`;
  return "not selected within the file budget";
}
