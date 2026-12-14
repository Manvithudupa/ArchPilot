import type { ProjectDetection } from "../parsers/project.js";
import { baseName, isSupportedSource } from "../parsers/language.js";
import type { EvidenceRule, FileRecord, ProjectConventions } from "../types.js";

interface NamingCount {
  style: string;
  count: number;
  examples: string[];
}

function classifyNaming(name: string): string {
  const withoutExtension = name.replace(/\.[^.]+$/, "");
  if (withoutExtension.includes("-")) return "kebab-case";
  if (withoutExtension.includes("_")) return "snake_case";
  if (/^[A-Z]/.test(withoutExtension)) return "PascalCase";
  if (/[a-z][A-Z]/.test(withoutExtension)) return "camelCase";
  return "lowercase";
}

export function detectNamingStyle(files: FileRecord[]): {
  style: string;
  evidence: string[];
} {
  const counts = new Map<string, NamingCount>();
  const considered = files
    .filter((file) => isSupportedSource(file.language) && !file.isTest)
    .filter((file) => !/^index\.[cm]?[jt]sx?$/.test(baseName(file.relPath)))
    .slice(0, 500);

  for (const file of considered) {
    const style = classifyNaming(baseName(file.relPath));
    const current = counts.get(style) ?? { style, count: 0, examples: [] };
    current.count += 1;
    if (current.examples.length < 3) current.examples.push(file.relPath);
    counts.set(style, current);
  }

  const ranked = [...counts.values()].sort(
    (a, b) => b.count - a.count || a.style.localeCompare(b.style),
  );
  const best = ranked[0];
  if (!best) return { style: "not detected", evidence: [] };
  return { style: best.style, evidence: best.examples };
}

function topFiles(
  files: FileRecord[],
  predicate: (file: FileRecord) => boolean,
  cap = 3,
): string[] {
  return files
    .filter(predicate)
    .map((file) => file.relPath)
    .sort()
    .slice(0, cap);
}

function countFlag(files: FileRecord[], flag: string): number {
  return files.filter((file) => file.flags[flag] === true).length;
}

function dependencyNames(project: ProjectDetection): Set<string> {
  return new Set(project.dependencies.map((dependency) => dependency.name.toLowerCase()));
}

export function detectConventions(
  files: FileRecord[],
  project: ProjectDetection,
  existingAgentFiles: string[],
): ProjectConventions {
  const rules: EvidenceRule[] = [];
  const suggested: EvidenceRule[] = [];
  const unknowns: string[] = [];
  const addRule = (text: string, evidence: string[]): void => {
    if (evidence.length === 0) return;
    rules.push({ text, evidence: [...new Set(evidence)].slice(0, 5) });
  };

  const naming = detectNamingStyle(files);
  if (naming.style !== "not detected") {
    addRule(`Source files use ${naming.style} names.`, naming.evidence);
  } else {
    unknowns.push("File naming style could not be detected from the available files.");
  }

  const sourceFiles = files.filter((file) => isSupportedSource(file.language));
  const jsFiles = files.filter(
    (file) => file.language === "typescript" || file.language === "javascript",
  );
  const relativeImports = jsFiles.filter((file) =>
    file.imports.some((specifier) => specifier.startsWith(".")),
  );
  const aliasImports = jsFiles.filter((file) =>
    file.imports.some((specifier) => specifier.startsWith("@/") || specifier.startsWith("~/")),
  );
  if (relativeImports.length > aliasImports.length && relativeImports.length > 0) {
    addRule(
      "Imports between local modules use relative paths.",
      topFiles(jsFiles, (file) => relativeImports.includes(file), 3),
    );
  } else if (aliasImports.length > 0) {
    addRule(
      "Imports use a path alias such as `@/` or `~/`.",
      topFiles(jsFiles, (file) => aliasImports.includes(file), 3),
    );
  }

  if (project.tsconfigStrict) {
    addRule("TypeScript strict mode is enabled.", ["tsconfig.json"]);
  }

  const tryCatchFiles = topFiles(files, (file) => file.flags.tryCatch === true);
  if (tryCatchFiles.length > 0) {
    addRule("Error paths use try/catch or language-equivalent error handling.", tryCatchFiles);
  }
  const customErrorFiles = topFiles(files, (file) => file.flags.customError === true);
  if (customErrorFiles.length > 0) {
    addRule("Custom error classes are used for domain errors.", customErrorFiles);
  }

  if (countFlag(files, "logger") > countFlag(files, "consoleLogging")) {
    addRule(
      "Logging uses a logger abstraction rather than direct console calls.",
      topFiles(files, (file) => file.flags.logger === true),
    );
  } else if (countFlag(files, "consoleLogging") > 0) {
    addRule(
      "Logging currently uses `console` calls.",
      topFiles(files, (file) => file.flags.consoleLogging === true),
    );
  } else {
    unknowns.push("Logging conventions were not detected.");
  }

  const dependencySet = dependencyNames(project);
  const validationLibraries = [...dependencySet]
    .filter((name) =>
      ["zod", "joi", "yup", "pydantic", "class-validator", "express-validator"].includes(name),
    )
    .sort();
  if (validationLibraries.length > 0) {
    addRule(`Input validation uses ${validationLibraries.join(", ")}.`, [
      "package.json / manifest dependencies",
    ]);
  } else if (topFiles(files, (file) => file.flags.validation === true).length > 0) {
    addRule(
      "Input validation libraries are used in source files.",
      topFiles(files, (file) => file.flags.validation === true),
    );
  }

  if (project.testFrameworks.length > 0) {
    addRule(`Tests use ${project.testFrameworks.join(", ")}.`, ["manifest or test configuration"]);
  }
  const testFiles = files.filter((file) => file.isTest);
  if (testFiles.length > 0) {
    const testDirs = [...new Set(testFiles.map((file) => file.relPath.split("/")[0] ?? "."))]
      .filter((entry) => entry.length > 0)
      .sort()
      .slice(0, 4);
    addRule("Automated tests live in dedicated test files and directories.", testDirs);
  } else {
    unknowns.push("No test files were detected, so test conventions are unknown.");
  }

  if (project.commands.test) {
    addRule(`Run tests with \`${project.commands.test}\`.`, [
      "package scripts or test configuration",
    ]);
  }
  if (project.commands.lint) {
    addRule(`Run lint checks with \`${project.commands.lint}\`.`, [
      "package scripts or lint configuration",
    ]);
  }
  if (project.commands.typecheck) {
    addRule(`Type checking uses \`${project.commands.typecheck}\`.`, [
      "package scripts or TypeScript configuration",
    ]);
  }
  if (project.commands.format) {
    addRule(`Formatting uses \`${project.commands.format}\`.`, [
      "package scripts or formatter configuration",
    ]);
  }

  const jsonFiles = topFiles(files, (file) => file.flags.jsonResponse === true);
  if (jsonFiles.length > 0) {
    addRule("API handlers return structured JSON responses.", jsonFiles);
  } else if (files.some((file) => file.role === "route")) {
    unknowns.push("API response patterns were not detected in route files.");
  }

  const databasePatterns: string[] = [];
  if (dependencySet.has("prisma") || dependencySet.has("@prisma/client")) {
    databasePatterns.push("Prisma");
    addRule("Database access uses Prisma.", ["package.json / prisma/schema.prisma"]);
  }
  if (dependencySet.has("drizzle-orm")) databasePatterns.push("Drizzle");
  if (dependencySet.has("typeorm")) databasePatterns.push("TypeORM");
  if (dependencySet.has("mongoose")) databasePatterns.push("Mongoose");
  if (dependencySet.has("sqlalchemy")) databasePatterns.push("SQLAlchemy");
  if (
    databasePatterns.length === 0 &&
    topFiles(files, (file) => file.flags.dbAccess === true).length > 0
  ) {
    databasePatterns.push("Direct database client usage");
  }
  if (databasePatterns.length === 0) {
    unknowns.push("Database access conventions were not detected.");
  }

  const apiResponsePatterns = jsonFiles.length > 0 ? ["Structured JSON responses"] : [];

  if (existingAgentFiles.length > 0) {
    addRule(
      "The repository already contains AI instruction files; follow them in addition to this report.",
      existingAgentFiles.slice(0, 5),
    );
  }

  if (project.hasEslint) {
    addRule("ESLint is configured for this repository.", ["eslint configuration or dependency"]);
  }
  if (project.hasPrettier) {
    addRule("Prettier is configured for formatting.", ["prettier configuration or dependency"]);
  }

  const sourceCount = sourceFiles.filter((file) => !file.isTest).length;
  if (testFiles.length === 0 && sourceCount > 0) {
    suggested.push({
      text: `Add tests for changed behavior using ${project.testFrameworks[0] ?? "the project test tool"}.`,
      evidence: ["No test files were detected."],
    });
  }
  if (!project.commands.test && sourceCount > 0) {
    suggested.push({
      text: "Add a test command to the package manifest or document the test command.",
      evidence: ["No test command was detected."],
    });
  }
  if (!project.commands.lint && sourceCount > 0) {
    suggested.push({
      text: "Add a lint command so agents and contributors can check style changes.",
      evidence: ["No lint command was detected."],
    });
  }
  if (!project.commands.typecheck && jsFiles.length > 0) {
    suggested.push({
      text: "Add a typecheck command for TypeScript or JavaScript projects.",
      evidence: ["No typecheck command was detected."],
    });
  }
  if (!project.commands.format) {
    suggested.push({
      text: "Document the formatting command used by contributors.",
      evidence: ["No format command was detected."],
    });
  }
  if (
    files.some((file) => file.role === "service") &&
    files.some((file) => file.role === "route")
  ) {
    suggested.push({
      text: "Keep route handlers thin and put business logic in the detected service layer.",
      evidence: [
        ...topFiles(files, (file) => file.role === "route", 2),
        ...topFiles(files, (file) => file.role === "service", 2),
      ],
    });
  }
  if (relativeImports.length === 0 && aliasImports.length === 0) {
    unknowns.push("Import style was not clear from the parsed files.");
  }
  if (tryCatchFiles.length === 0 && customErrorFiles.length === 0) {
    unknowns.push("Error handling conventions were not detected.");
  }
  if (!project.tsconfigStrict && jsFiles.length > 0) {
    unknowns.push("TypeScript strictness could not be confirmed from tsconfig.json.");
  }
  unknowns.push(
    "Conventions are inferred statically from paths, manifests, and syntax; runtime behavior is not checked.",
  );

  return {
    namingStyle: naming.style,
    namingEvidence: naming.evidence,
    rules: rules.slice(0, 25),
    suggested: suggested.slice(0, 8),
    unknowns: [...new Set(unknowns)].slice(0, 10),
    commands: project.commands,
    validationLibraries,
    apiResponsePatterns,
    databasePatterns,
  };
}
