import type {
  Confidence,
  TaskAction,
  TaskArtifact,
  TaskConstraint,
  TaskInterpretation,
} from "../types.js";
import { detectIntent, normalizeWord, splitWords } from "../ranking/tokenize.js";
import { ARTIFACT_WORDS, matchDomainDefinitions, strongestDomainMatches } from "./domains.js";

const ACTION_WORDS = new Set([
  "add",
  "create",
  "implement",
  "introduce",
  "build",
  "support",
  "modify",
  "update",
  "change",
  "improve",
  "extend",
  "adjust",
  "tweak",
  "refactor",
  "restructure",
  "rewrite",
  "move",
  "extract",
  "fix",
  "bug",
  "repair",
  "broken",
  "error",
  "remove",
  "delete",
  "drop",
  "deprecate",
  "migrate",
  "migration",
  "migrations",
  "test",
  "tests",
  "testing",
  "coverage",
  "document",
  "docs",
  "readme",
  "guide",
]);

const TECHNICAL_TERMS = new Set([
  "api",
  "csv",
  "database",
  "db",
  "email",
  "jwt",
  "migration",
  "oauth",
  "pdf",
  "prisma",
  "rbac",
  "sql",
  "sso",
  "stripe",
  "webhook",
  "websocket",
  "zod",
]);

const CONSTRAINT_WORDS = new Set([
  "without",
  "preserve",
  "keep",
  "compatible",
  "compatibility",
  "backward",
  "backwards",
  "existing",
  "avoid",
  "do",
  "not",
]);

function actionFromIntent(intent: ReturnType<typeof detectIntent>): TaskAction {
  return intent === "change" ? "modify" : intent;
}

function detectArtifacts(
  words: string[],
  domainMatches: ReturnType<typeof matchDomainDefinitions>,
) {
  const found = new Set<TaskArtifact>();
  for (const [artifact, artifactWords] of Object.entries(ARTIFACT_WORDS) as [
    TaskArtifact,
    string[],
  ][]) {
    if (artifactWords.some((word) => words.includes(normalizeWord(word)))) found.add(artifact);
  }
  for (const match of domainMatches) {
    for (const artifact of match.definition.artifacts) found.add(artifact);
  }
  return [...found].slice(0, 8);
}

function detectConstraints(task: string): TaskConstraint[] {
  const constraints: TaskConstraint[] = [];
  const add = (text: string, kind: TaskConstraint["kind"]): void => {
    if (!constraints.some((entry) => entry.text === text)) constraints.push({ text, kind });
  };
  const preserve = /without\s+(?:changing|breaking|touching)\s+([^,.]+)/i.exec(task);
  if (preserve?.[1]) {
    const detail = preserve[1].trim();
    add(
      `Preserve ${detail}${/\b(?:api|interface|session|contract)\b/i.test(detail) ? "" : " compatibility"}.`,
      "preserve-api",
    );
  }
  if (/\b(?:preserve|keep)\s+(?:the\s+)?(?:existing\s+)?(?:public\s+)?api\b/i.test(task)) {
    add("Preserve the existing public API.", "preserve-api");
  }
  if (/\bbackwards?[- ]compatible\b|\bpreserve compatibility\b/i.test(task)) {
    add("Preserve backward compatibility.", "compatibility");
  }
  if (/\badd\s+(?:or\s+update\s+)?tests?\b|\bwith tests?\b/i.test(task)) {
    add("Add or update tests for the change.", "add-tests");
  }
  if (/\bdo not\s+(?:change|modify|break)\s+([^,.]+)/i.test(task)) {
    add("Do not change the named contract or behavior without review.", "other");
  }
  return constraints.slice(0, 4);
}

function interpretationConfidence(
  domains: ReturnType<typeof matchDomainDefinitions>,
  action: TaskAction,
  concepts: string[],
  ambiguity: string[],
): Confidence {
  if (domains.length === 0) return "low";
  if (domains.length > 0 && concepts.length >= 3 && action !== "modify" && ambiguity.length === 0) {
    return "high";
  }
  return "medium";
}

/**
 * Interpret a task without a cloud model. The result is deliberately narrow:
 * it reports what was recognized and where the task is ambiguous.
 */
export function interpretTask(task: string): TaskInterpretation {
  const raw = task.trim();
  const words = splitWords(raw);
  const normalizedWords = words.map(normalizeWord);
  const allDomainMatches = matchDomainDefinitions(normalizedWords);
  const domains = strongestDomainMatches(allDomainMatches);
  const action = actionFromIntent(detectIntent(raw));
  const technicalTerms = [
    ...new Set(normalizedWords.filter((word) => TECHNICAL_TERMS.has(word))),
  ].sort();
  const domainTerms = [...new Set(domains.flatMap((match) => match.matchedTerms))];
  const conceptWords = [
    ...new Set(
      normalizedWords.filter(
        (word) =>
          !ACTION_WORDS.has(word) &&
          !CONSTRAINT_WORDS.has(word) &&
          ARTIFACT_WORDS.service.length >= 0 &&
          word.length >= 3,
      ),
    ),
  ];
  const concepts = [...new Set([...domainTerms, ...technicalTerms, ...conceptWords])].slice(0, 10);
  const artifacts = detectArtifacts(normalizedWords, domains);
  const constraints = detectConstraints(raw);
  const ambiguity: string[] = [];
  if (
    action === "modify" &&
    !/\b(?:modify|update|change|improve|extend|adjust|tweak)\b/i.test(raw)
  ) {
    ambiguity.push("No clear action verb was found. ArchPilot treated this as a change.");
  }
  if (allDomainMatches.length === 0) {
    ambiguity.push(
      "No known domain term matched. The task may be valid, but file selection has less evidence.",
    );
  } else if (domains.length > 1) {
    ambiguity.push(
      `The task matches more than one domain: ${domains
        .map((match) => match.definition.label)
        .join(", ")}. Confirm the intended area.`,
    );
  }
  if (normalizedWords.length < 2) {
    ambiguity.push(
      "The task is very short. Add a domain, file, or behavior if the result is broad.",
    );
  }

  return {
    raw,
    action,
    domains: domains.map((match) => match.definition.id),
    domainLabels: domains.map((match) => match.definition.label),
    concepts,
    technicalTerms,
    artifacts,
    constraints,
    confidence: interpretationConfidence(domains, action, concepts, ambiguity),
    ambiguity,
  };
}

export function actionLabel(action: TaskAction): string {
  switch (action) {
    case "add":
      return "add";
    case "modify":
      return "modify";
    case "refactor":
      return "refactor";
    case "fix":
      return "fix";
    case "remove":
      return "remove";
    case "migrate":
      return "migrate";
    case "test":
      return "test";
    case "document":
      return "document";
  }
}
