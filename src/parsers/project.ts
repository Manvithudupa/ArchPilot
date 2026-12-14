import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { DependencyInfo } from "../types.js";

export interface ProjectDetection {
  packageManager: string | null;
  frameworks: string[];
  testFrameworks: string[];
  scripts: Record<string, string>;
  dependencies: DependencyInfo[];
  manifests: string[];
  tsconfigStrict: boolean;
  hasEslint: boolean;
  hasPrettier: boolean;
  commands: Record<string, string | null>;
  notes: string[];
}

const MAX_MANIFEST_BYTES = 2_000_000;

function readText(path: string): string | null {
  try {
    if (!existsSync(path)) return null;
    if (statSync(path).size > MAX_MANIFEST_BYTES) return null;
    return readFileSync(path, "utf8").replace(/^\uFEFF/, "");
  } catch {
    return null;
  }
}

function readJson(path: string): Record<string, unknown> | null {
  const content = readText(path);
  if (content === null) return null;
  try {
    const parsed: unknown = JSON.parse(content);
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function stripJsonComments(input: string): string {
  return input
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/,(\s*[}\]])/g, "$1");
}

function readLooseJson(path: string): Record<string, unknown> | null {
  const content = readText(path);
  if (content === null) return null;
  try {
    return JSON.parse(stripJsonComments(content)) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function depVersion(value: unknown): string {
  return typeof value === "string" ? value : "unknown";
}

function collectNodePackage(
  root: string,
  relPath: string,
  dependencies: Map<string, DependencyInfo>,
  scripts: Record<string, string>,
  packageManagerField: string | null,
): { isRoot: boolean; packageManagerField: string | null } {
  const parsed = readJson(join(root, relPath));
  if (!parsed) return { isRoot: false, packageManagerField };
  const isRoot = relPath === "package.json";
  for (const field of ["dependencies", "devDependencies"] as const) {
    const group = parsed[field];
    if (!group || typeof group !== "object") continue;
    for (const [name, version] of Object.entries(group as Record<string, unknown>)) {
      dependencies.set(name, {
        name,
        version: depVersion(version),
        dev: field === "devDependencies",
        ecosystem: "node",
      });
    }
  }
  if (isRoot) {
    const rootScripts = parsed.scripts;
    if (rootScripts && typeof rootScripts === "object") {
      for (const [name, command] of Object.entries(rootScripts as Record<string, unknown>)) {
        if (typeof command === "string") scripts[name] = command;
      }
    }
  }
  const fieldManager = typeof parsed.packageManager === "string" ? parsed.packageManager : null;
  return {
    isRoot,
    packageManagerField: isRoot ? (fieldManager ?? packageManagerField) : packageManagerField,
  };
}

function detectPython(
  root: string,
  dependencies: Map<string, DependencyInfo>,
): { manifests: string[]; notes: string[] } {
  const manifests: string[] = [];
  const notes: string[] = [];
  const pyproject = readText(join(root, "pyproject.toml"));
  if (pyproject !== null) {
    manifests.push("pyproject.toml");
    const namePattern = /["']([A-Za-z0-9_.-]{2,})(?:\[[^\]]*\])?\s*(?:[<>=!~^][^"']*)?["']/g;
    for (const match of pyproject.matchAll(namePattern)) {
      const name = match[1];
      if (!name || !/[a-z]/i.test(name)) continue;
      if (/^(true|false|python|readme|license)$/i.test(name)) continue;
      dependencies.set(name.toLowerCase(), {
        name,
        version: "declared",
        dev: /dev|test/i.test(pyproject.slice(Math.max(0, match.index - 300), match.index)),
        ecosystem: "python",
      });
      if (dependencies.size > 1000) break;
    }
  }
  const requirements = readText(join(root, "requirements.txt"));
  if (requirements !== null) {
    manifests.push("requirements.txt");
    for (const line of requirements.split(/\r?\n/)) {
      const clean = line.split("#")[0]?.trim() ?? "";
      if (!clean) continue;
      const match = /^([A-Za-z0-9_.-]+)(?:\[[^\]]*\])?/.exec(clean);
      if (!match?.[1]) continue;
      dependencies.set(match[1].toLowerCase(), {
        name: match[1],
        version: clean.slice(match[1].length).trim() || "declared",
        dev: false,
        ecosystem: "python",
      });
    }
  }
  const setupPy = readText(join(root, "setup.py"));
  if (setupPy !== null) {
    manifests.push("setup.py");
    for (const match of setupPy.matchAll(
      /["']([A-Za-z0-9_.-]{2,})(?:\[[^\]]*\])?\s*(?:[<>=!~][^"']*)?["']/g,
    )) {
      const name = match[1];
      if (!name) continue;
      dependencies.set(name.toLowerCase(), {
        name,
        version: "declared",
        dev: false,
        ecosystem: "python",
      });
    }
  }
  if (manifests.length === 0 && readText(join(root, "Pipfile")) !== null) {
    manifests.push("Pipfile");
  }
  return { manifests, notes };
}

function detectGo(root: string): {
  manifests: string[];
  dependencies: DependencyInfo[];
  moduleName: string | null;
} {
  const manifestPath = join(root, "go.mod");
  const content = readText(manifestPath);
  if (content === null) return { manifests: [], dependencies: [], moduleName: null };
  const dependencies: DependencyInfo[] = [];
  const moduleName = /^module\s+(\S+)/m.exec(content)?.[1] ?? null;
  for (const line of content.split(/\r?\n/)) {
    const match = /^\s*(?:require\s+)?([a-z0-9][\w./-]*\.[\w./-]+)\s+v[^\s]+/i.exec(line);
    if (!match?.[1]) continue;
    dependencies.push({
      name: match[1],
      version: line.trim().split(/\s+/).pop() ?? "declared",
      dev: false,
      ecosystem: "go",
    });
  }
  return { manifests: ["go.mod"], dependencies, moduleName };
}

const NODE_FRAMEWORK_DEPENDENCIES: Record<string, string> = {
  next: "Next.js",
  react: "React",
  express: "Express",
  "@nestjs/core": "NestJS",
  vite: "Vite",
  prisma: "Prisma",
  "@prisma/client": "Prisma",
  vitest: "Vitest",
  jest: "Jest",
  vue: "Vue",
  "@sveltejs/kit": "SvelteKit",
  fastify: "Fastify",
  koa: "Koa",
  "react-router": "React Router",
  "react-router-dom": "React Router",
  expo: "Expo",
  "@angular/core": "Angular",
};

const PYTHON_FRAMEWORK_DEPENDENCIES: Record<string, string> = {
  fastapi: "FastAPI",
  django: "Django",
  flask: "Flask",
  pytest: "Pytest",
  sqlalchemy: "SQLAlchemy",
  pydantic: "Pydantic",
};

const GO_FRAMEWORK_DEPENDENCIES: Record<string, string> = {
  "github.com/gin-gonic/gin": "Gin",
  "github.com/labstack/echo": "Echo",
  "github.com/gofiber/fiber": "Fiber",
};

export function detectProject(root: string, knownFiles: string[] = []): ProjectDetection {
  const notes: string[] = [];
  const dependencies = new Map<string, DependencyInfo>();
  const scripts: Record<string, string> = {};
  const manifests: string[] = [];
  let packageManagerField: string | null = null;

  const packageJsonPaths = knownFiles
    .filter((file) => file === "package.json" || file.endsWith("/package.json"))
    .sort((a, b) => (a === "package.json" ? -1 : b === "package.json" ? 1 : a.localeCompare(b)));
  if (!packageJsonPaths.includes("package.json") && existsSync(join(root, "package.json"))) {
    packageJsonPaths.unshift("package.json");
  }
  for (const relPath of packageJsonPaths) {
    const result = collectNodePackage(root, relPath, dependencies, scripts, packageManagerField);
    packageManagerField = result.packageManagerField;
    manifests.push(relPath);
  }

  const python = detectPython(root, dependencies);
  manifests.push(...python.manifests);
  notes.push(...python.notes);

  const go = detectGo(root);
  manifests.push(...go.manifests);
  for (const dependency of go.dependencies) {
    if (!dependencies.has(dependency.name)) dependencies.set(dependency.name, dependency);
  }

  let packageManager: string | null = null;
  if (packageManagerField) {
    packageManager = packageManagerField.split("@")[0] ?? packageManagerField;
  } else if (existsSync(join(root, "pnpm-lock.yaml"))) {
    packageManager = "pnpm";
  } else if (existsSync(join(root, "yarn.lock"))) {
    packageManager = "yarn";
  } else if (existsSync(join(root, "bun.lockb"))) {
    packageManager = "bun";
  } else if (packageJsonPaths.length > 0) {
    packageManager = "npm";
  }

  const frameworks = new Set<string>();
  const testFrameworks = new Set<string>();
  for (const name of dependencies.keys()) {
    const nodeFramework = NODE_FRAMEWORK_DEPENDENCIES[name];
    if (nodeFramework) frameworks.add(nodeFramework);
    const pythonFramework = PYTHON_FRAMEWORK_DEPENDENCIES[name.toLowerCase()];
    if (pythonFramework) frameworks.add(pythonFramework);
    const goFramework = GO_FRAMEWORK_DEPENDENCIES[name];
    if (goFramework) frameworks.add(goFramework);
  }

  const configChecks: [string, string][] = [
    ["next.config.js", "Next.js"],
    ["next.config.mjs", "Next.js"],
    ["next.config.ts", "Next.js"],
    ["vite.config.ts", "Vite"],
    ["vite.config.js", "Vite"],
    ["prisma/schema.prisma", "Prisma"],
    ["manage.py", "Django"],
    ["pytest.ini", "Pytest"],
    ["vitest.config.ts", "Vitest"],
    ["jest.config.ts", "Jest"],
  ];
  for (const [file, framework] of configChecks) {
    if (existsSync(join(root, file))) frameworks.add(framework);
  }
  for (const [name, framework] of Object.entries(NODE_FRAMEWORK_DEPENDENCIES)) {
    if (["Vitest", "Jest"].includes(framework) && dependencies.has(name))
      testFrameworks.add(framework);
  }
  for (const [name, framework] of Object.entries(PYTHON_FRAMEWORK_DEPENDENCIES)) {
    if (framework === "Pytest" && dependencies.has(name)) testFrameworks.add(framework);
  }
  if (go.manifests.length > 0) testFrameworks.add("Go test");
  if (testFrameworks.size === 0) {
    if (dependencies.has("vitest") || existsSync(join(root, "vitest.config.ts")))
      testFrameworks.add("Vitest");
    if (dependencies.has("jest") || existsSync(join(root, "jest.config.ts")))
      testFrameworks.add("Jest");
    if (dependencies.has("pytest") || existsSync(join(root, "pytest.ini")))
      testFrameworks.add("Pytest");
  }

  const tsconfig = readLooseJson(join(root, "tsconfig.json"));
  let tsconfigStrict = false;
  if (tsconfig) {
    const options = tsconfig.compilerOptions;
    if (
      options &&
      typeof options === "object" &&
      (options as Record<string, unknown>).strict === true
    ) {
      tsconfigStrict = true;
    }
  }
  if (!tsconfigStrict) {
    const rawTsconfig = readText(join(root, "tsconfig.json"));
    if (rawTsconfig && /"strict"\s*:\s*true/.test(rawTsconfig)) tsconfigStrict = true;
  }

  const hasEslint =
    existsSync(join(root, "eslint.config.js")) ||
    existsSync(join(root, "eslint.config.mjs")) ||
    existsSync(join(root, ".eslintrc")) ||
    existsSync(join(root, ".eslintrc.json")) ||
    dependencies.has("eslint");
  const hasPrettier =
    existsSync(join(root, ".prettierrc")) ||
    existsSync(join(root, ".prettierrc.json")) ||
    existsSync(join(root, "prettier.config.js")) ||
    dependencies.has("prettier");

  const commands: Record<string, string | null> = {
    test: null,
    lint: null,
    typecheck: null,
    format: null,
    build: null,
    dev: null,
  };
  const run = (script: string): string => {
    if (packageManager === "npm" || packageManager === null) return `npm run ${script}`;
    if (script === "test") return `${packageManager} test`;
    return `${packageManager} run ${script}`;
  };
  if (scripts.test) commands.test = run("test");
  if (scripts.lint) commands.lint = run("lint");
  if (scripts.typecheck) commands.typecheck = run("typecheck");
  if (scripts.format) commands.format = run("format");
  if (scripts.build) commands.build = run("build");
  if (scripts.dev) commands.dev = run("dev");

  if (!commands.test) {
    if (testFrameworks.has("Pytest")) commands.test = "pytest";
    else if (testFrameworks.has("Go test")) commands.test = "go test ./...";
  }
  if (!commands.lint) {
    if (hasEslint)
      commands.lint = packageManager ? runExec(packageManager, "eslint", ".") : "npx eslint .";
    else if (dependencies.has("ruff")) commands.lint = "ruff check .";
    else if (go.manifests.length > 0) commands.lint = "go vet ./...";
  }
  if (!commands.typecheck) {
    if (tsconfig)
      commands.typecheck = packageManager
        ? runExec(packageManager, "tsc", "--noEmit")
        : "npx tsc --noEmit";
    else if (dependencies.has("mypy")) commands.typecheck = "mypy .";
  }
  if (!commands.format) {
    if (hasPrettier)
      commands.format = packageManager
        ? runExec(packageManager, "prettier", "--write .")
        : "npx prettier --write .";
    else if (dependencies.has("ruff")) commands.format = "ruff format .";
    else if (go.manifests.length > 0) commands.format = "gofmt -w .";
  }
  if (!commands.build && go.manifests.length > 0) commands.build = "go build ./...";

  return {
    packageManager,
    frameworks: [...frameworks].sort(),
    testFrameworks: [...testFrameworks].sort(),
    scripts,
    dependencies: [...dependencies.values()].sort((a, b) => a.name.localeCompare(b.name)),
    manifests: [...new Set(manifests)].sort(),
    tsconfigStrict,
    hasEslint,
    hasPrettier,
    commands,
    notes,
  };
}

function runExec(packageManager: string, binary: string, args: string): string {
  if (packageManager === "npm") return `npx ${binary} ${args}`;
  if (packageManager === "pnpm") return `pnpm exec ${binary} ${args}`;
  if (packageManager === "yarn") return `yarn ${binary} ${args}`;
  return `npx ${binary} ${args}`;
}
