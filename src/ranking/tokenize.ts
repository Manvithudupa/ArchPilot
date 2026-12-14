const STOP_WORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "into",
  "from",
  "this",
  "that",
  "then",
  "than",
  "when",
  "where",
  "what",
  "should",
  "would",
  "could",
  "关于",
  "please",
  "make",
  "using",
  "use",
  "add",
  "create",
  "implement",
  "update",
  "change",
  "refactor",
  "fix",
  "remove",
  "delete",
  "new",
  "feature",
  "task",
  "code",
]);

const SYNONYM_GROUPS: string[][] = [
  [
    "auth",
    "authentication",
    "authenticate",
    "login",
    "signin",
    "password",
    "passwordless",
    "session",
    "oauth",
  ],
  ["permission", "permissions", "rbac", "role", "roles"],
  ["invite", "invitation", "invitations", "team", "teams", "member", "members"],
  ["payment", "payments", "billing", "invoice", "checkout", "subscription", "stripe"],
  ["test", "tests", "spec", "specs", "testing"],
  ["api", "apis", "route", "routes", "endpoint", "endpoints", "handler", "handlers", "controller"],
  [
    "database",
    "db",
    "prisma",
    "sql",
    "query",
    "queries",
    "schema",
    "model",
    "models",
    "migration",
    "migrations",
  ],
  ["ui", "component", "components", "page", "pages", "form", "button", "layout"],
  ["email", "emails", "mail", "notification", "notifications"],
  ["config", "configuration", "settings", "setup", "dependency", "dependencies"],
  ["validation", "validate", "validator", "valid"],
  ["report", "reports", "reporting", "export", "exports", "csv"],
  ["user", "users", "profile", "profiles", "account", "accounts"],
];

export function normalizeWord(word: string): string {
  let value = word.toLowerCase();
  if (value.endsWith("'s")) value = value.slice(0, -2);
  if (value.length > 4 && value.endsWith("ies")) value = `${value.slice(0, -3)}y`;
  else if (value.length > 4 && value.endsWith("ses")) value = value.slice(0, -2);
  else if (value.length > 3 && value.endsWith("s") && !value.endsWith("ss"))
    value = value.slice(0, -1);
  return value;
}

export function splitWords(input: string): string[] {
  return input
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .map((word) => word.trim())
    .filter((word) => word.length > 1);
}

export type TaskIntent =
  "add" | "modify" | "refactor" | "fix" | "remove" | "migrate" | "test" | "document" | "change";

export interface TaskTerms {
  tokens: Set<string>;
  rawTokens: string[];
  intent: TaskIntent;
  phrase: string;
}

export function detectIntent(task: string): TaskIntent {
  const lower = task.toLowerCase();
  if (/\b(?:refactor|restructure|rewrite|move|extract)\b/.test(lower)) return "refactor";
  if (/\b(?:fix|bug|repair|broken|error|regression)\b/.test(lower)) return "fix";
  if (/\b(?:remove|delete|drop|deprecate)\b/.test(lower)) return "remove";
  if (/\b(?:migrat(?:e|ion|ions))\b/.test(lower)) return "migrate";
  if (/\b(?:test|tests|testing|coverage)\b/.test(lower)) return "test";
  if (/\b(?:document|docs|readme|guide)\b/.test(lower)) return "document";
  if (/\b(?:add|create|implement|introduce|build|support)\b/.test(lower)) return "add";
  if (/\b(?:modify|update|change|improve|extend|adjust|tweak)\b/.test(lower)) return "modify";
  return "change";
}

export function tokenizeTask(task: string): TaskTerms {
  const rawTokens = splitWords(task).filter((word) => !STOP_WORDS.has(word));
  const tokens = new Set<string>();
  for (const raw of rawTokens) {
    const normalized = normalizeWord(raw);
    tokens.add(normalized);
    for (const group of SYNONYM_GROUPS) {
      if (group.some((entry) => normalizeWord(entry) === normalized)) {
        for (const entry of group) tokens.add(normalizeWord(entry));
      }
    }
  }
  return { tokens, rawTokens, intent: detectIntent(task), phrase: task.trim() };
}

export function pathTokens(relPath: string): Set<string> {
  const withoutExtension = relPath.replace(/\.[^.]+$/, "");
  return new Set(splitWords(withoutExtension).map(normalizeWord));
}
