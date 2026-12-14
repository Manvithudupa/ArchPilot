import type { TaskArtifact } from "../types.js";

export interface DomainDefinition {
  id: string;
  label: string;
  terms: string[];
  artifacts: TaskArtifact[];
}

/**
 * Known product domains. These are search aids, not a taxonomy of every
 * possible repository. A domain is only reported when repository evidence
 * supports it.
 */
export const DOMAIN_DEFINITIONS: DomainDefinition[] = [
  {
    id: "authentication",
    label: "Authentication and permissions",
    terms: [
      "auth",
      "authentication",
      "authenticate",
      "oauth",
      "login",
      "signin",
      "session",
      "password",
      "permission",
      "permissions",
      "rbac",
      "role",
      "roles",
      "jwt",
      "sso",
      "mfa",
    ],
    artifacts: ["route", "service", "provider", "test"],
  },
  {
    id: "invitations",
    label: "Invitations and teams",
    terms: [
      "invite",
      "invitation",
      "invitations",
      "team",
      "teams",
      "member",
      "members",
      "onboarding",
    ],
    artifacts: ["route", "service", "model", "helper", "test"],
  },
  {
    id: "payments",
    label: "Payments and billing",
    terms: [
      "payment",
      "payments",
      "billing",
      "invoice",
      "checkout",
      "subscription",
      "stripe",
      "refund",
      "price",
      "pricing",
    ],
    artifacts: ["route", "service", "model", "test"],
  },
  {
    id: "users",
    label: "Users and profiles",
    terms: ["user", "users", "profile", "profiles", "account", "accounts"],
    artifacts: ["route", "service", "model", "test"],
  },
  {
    id: "reporting",
    label: "Reporting and exports",
    terms: [
      "report",
      "reports",
      "reporting",
      "export",
      "exports",
      "csv",
      "analytics",
      "dashboard",
      "dashboards",
      "metric",
      "metrics",
    ],
    artifacts: ["service", "helper", "test"],
  },
  {
    id: "validation",
    label: "Input validation",
    terms: ["validation", "validate", "validator", "schema", "zod", "joi", "yup", "sanitize"],
    artifacts: ["middleware", "route", "test"],
  },
  {
    id: "notifications",
    label: "Email and notifications",
    terms: ["email", "emails", "mail", "notification", "notifications", "sms", "template"],
    artifacts: ["service", "helper", "test"],
  },
  {
    id: "database",
    label: "Database and migrations",
    terms: [
      "database",
      "databases",
      "db",
      "migration",
      "migrations",
      "migrate",
      "sql",
      "prisma",
      "table",
      "tables",
      "column",
      "columns",
    ],
    artifacts: ["migration", "model", "config", "test"],
  },
  {
    id: "ui",
    label: "User interface",
    terms: [
      "ui",
      "component",
      "components",
      "page",
      "pages",
      "form",
      "button",
      "layout",
      "frontend",
    ],
    artifacts: ["component", "test"],
  },
  {
    id: "api",
    label: "API and routing",
    terms: ["api", "route", "routes", "endpoint", "endpoints", "controller", "handler"],
    artifacts: ["route", "service", "test"],
  },
  {
    id: "configuration",
    label: "Configuration",
    terms: ["config", "configuration", "settings", "env", "environment", "deployment", "setup"],
    artifacts: ["config", "documentation"],
  },
];

export const ARTIFACT_WORDS: Record<TaskArtifact, string[]> = {
  route: ["route", "routes", "endpoint", "endpoints", "controller", "handler"],
  service: ["service", "services", "usecase", "usecases"],
  model: ["model", "models", "schema", "schemas", "entity", "entities"],
  component: ["component", "components", "ui", "page", "pages", "form"],
  middleware: ["middleware", "validator", "validation"],
  migration: ["migration", "migrations", "migrate", "sql"],
  test: ["test", "tests", "testing", "spec", "specs"],
  config: ["config", "configuration", "settings", "env", "setup", "provider"],
  documentation: ["document", "documentation", "docs", "readme", "guide"],
  provider: ["provider", "providers", "oauth", "sso"],
  helper: ["helper", "helpers", "util", "utils", "lib"],
};

export interface MatchedDomain {
  definition: DomainDefinition;
  matchedTerms: string[];
  score: number;
}

/**
 * Match normalized task words against known domain terms. Short terms do not
 * match by substring, which prevents "api" from matching "capital".
 */
export function matchDomainDefinitions(words: string[]): MatchedDomain[] {
  const uniqueWords = [...new Set(words)];
  const matches: MatchedDomain[] = [];
  for (const definition of DOMAIN_DEFINITIONS) {
    const matchedTerms = new Set<string>();
    let score = 0;
    for (const term of definition.terms) {
      const normalizedTerm = term.toLowerCase();
      const exact = uniqueWords.includes(normalizedTerm);
      const stem =
        !exact &&
        normalizedTerm.length >= 5 &&
        uniqueWords.some(
          (word) =>
            word.startsWith(normalizedTerm) ||
            (word.length >= 5 && normalizedTerm.startsWith(word)),
        );
      if (!exact && !stem) continue;
      matchedTerms.add(normalizedTerm);
      score += exact ? 2 : 1;
    }
    if (score > 0) {
      matches.push({
        definition,
        matchedTerms: [...matchedTerms].sort(),
        score,
      });
    }
  }
  return matches.sort(
    (a, b) => b.score - a.score || a.definition.id.localeCompare(b.definition.id),
  );
}

/**
 * Keep the strongest domain or domains. A weak incidental term such as "api"
 * does not become a second domain when "authentication" is much stronger.
 */
export function strongestDomainMatches(matches: MatchedDomain[]): MatchedDomain[] {
  if (matches.length === 0) return [];
  const best = matches[0]?.score ?? 0;
  const floor = best >= 3 ? best - 1 : 1;
  return matches.filter((match) => match.score >= floor);
}
