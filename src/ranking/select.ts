import type { RankedFile } from "../types.js";

export interface SelectRelevantOptions {
  maxFiles: number;
  minScore: number;
  includeLowConfidence?: boolean;
}

export interface FileSelection {
  /** Medium- or high-confidence files that pass the threshold. */
  selected: RankedFile[];
  /** Weak or low-confidence candidates offered only for manual review. */
  possibleFiles: RankedFile[];
  noStrongMatches: boolean;
  minScore: number;
  note?: string;
}

/**
 * Select files without padding. A file is relevant only when it has positive
 * evidence, reaches the configured threshold, and is not low confidence.
 * Low-confidence files are shown for manual review, not presented as answers.
 */
export function selectRelevantFiles(
  ranked: RankedFile[],
  options: SelectRelevantOptions,
): FileSelection {
  const candidates = ranked
    .filter((entry) => !entry.file.isTest && entry.score > 0 && entry.reasons.length > 0)
    .sort((a, b) => b.score - a.score || a.file.relPath.localeCompare(b.file.relPath));

  const confident = candidates.filter(
    (entry) => entry.score >= options.minScore && entry.confidence !== "low",
  );
  const weak = candidates
    .filter((entry) => entry.score < options.minScore || entry.confidence === "low")
    .map((entry) => ({ ...entry, confidence: "low" as const }));

  if (confident.length > 0) {
    if (options.includeLowConfidence && weak.length > 0) {
      return {
        selected: [...confident, ...weak].slice(0, options.maxFiles),
        possibleFiles: [],
        noStrongMatches: false,
        minScore: options.minScore,
        note: "Low-confidence files are included because --include-low-confidence was set. They are labeled low.",
      };
    }
    return {
      selected: confident.slice(0, options.maxFiles),
      possibleFiles: [],
      noStrongMatches: false,
      minScore: options.minScore,
    };
  }

  if (options.includeLowConfidence && weak.length > 0) {
    return {
      selected: weak.slice(0, options.maxFiles),
      possibleFiles: [],
      noStrongMatches: true,
      minScore: options.minScore,
      note: `No strongly relevant files were found. Low-confidence files are included because --include-low-confidence was set. Score threshold: ${options.minScore}.`,
    };
  }

  return {
    selected: [],
    possibleFiles: weak.slice(0, Math.min(options.maxFiles, 5)),
    noStrongMatches: true,
    minScore: options.minScore,
    note:
      weak.length > 0
        ? `No strongly relevant files were found. The files below scored below the relevance threshold (${options.minScore}) or have low confidence. They are suggestions for manual review only.`
        : "No strongly relevant files were found. Inspect the repository manually or describe the task with more specific names.",
  };
}
