import { afterEach, describe, expect, it } from "vitest";
import {
  detectLanguage,
  detectRole,
  isSupportedSource,
  isTestFile,
} from "../../src/parsers/language.js";
import { detectProject } from "../../src/parsers/project.js";
import { cleanupTempRepos, createTempRepo } from "../helpers/repo.js";

afterEach(cleanupTempRepos);

describe("language and role detection", () => {
  it("detects supported languages by extension", () => {
    expect(detectLanguage("src/a.ts")).toBe("typescript");
    expect(detectLanguage("a.py")).toBe("python");
    expect(detectLanguage("cmd/main.go")).toBe("go");
    expect(detectLanguage("a.rb")).toBe("ruby");
    expect(isSupportedSource("typescript")).toBe(true);
    expect(isSupportedSource("ruby")).toBe(false);
  });

  it("detects test files across supported languages", () => {
    expect(isTestFile("tests/invitation.test.ts")).toBe(true);
    expect(isTestFile("src/a.spec.tsx")).toBe(true);
    expect(isTestFile("app/test_main.py")).toBe(true);
    expect(isTestFile("pkg/server_test.go")).toBe(true);
    expect(isTestFile("src/main.ts")).toBe(false);
  });

  it("assigns file roles from paths", () => {
    expect(detectRole("tests/a.test.ts")).toBe("test");
    expect(detectRole("src/app/api/teams/route.ts")).toBe("route");
    expect(detectRole("src/services/payment-service.ts")).toBe("service");
    expect(detectRole("src/models/user.ts")).toBe("model");
    expect(detectRole("src/components/Button.tsx")).toBe("component");
    expect(detectRole("src/lib/format.ts")).toBe("source");
    expect(detectRole("package.json")).toBe("manifest");
    expect(detectRole("tsconfig.json")).toBe("config");
    expect(detectRole("README.md")).toBe("documentation");
  });
});

describe("project detection", () => {
  it("detects package manager, frameworks, scripts, and strict TypeScript", () => {
    const root = createTempRepo({
      "package.json": JSON.stringify({
        name: "demo",
        scripts: { test: "vitest run", lint: "eslint .", typecheck: "tsc --noEmit" },
        dependencies: { next: "15.0.0", react: "19.0.0", "@prisma/client": "6.0.0" },
        devDependencies: { prisma: "6.0.0", vitest: "2.0.0", eslint: "9.0.0" },
      }),
      "tsconfig.json": '{\n  // strict mode\n  "compilerOptions": { "strict": true }\n}\n',
    });
    const detection = detectProject(root, ["package.json", "tsconfig.json"]);
    expect(detection.packageManager).toBe("npm");
    expect(detection.frameworks).toEqual(expect.arrayContaining(["Next.js", "React", "Prisma"]));
    expect(detection.testFrameworks).toContain("Vitest");
    expect(detection.tsconfigStrict).toBe(true);
    expect(detection.commands.test).toBe("npm run test");
    expect(detection.commands.typecheck).toBe("npm run typecheck");
    expect(detection.hasEslint).toBe(true);
  });

  it("detects Python frameworks from pyproject", () => {
    const root = createTempRepo({
      "pyproject.toml": [
        "[project]",
        'name = "demo"',
        'dependencies = ["fastapi>=0.115", "pytest>=8"]',
      ].join("\n"),
      "requirements.txt": "pydantic>=2\n",
    });
    const detection = detectProject(root, ["pyproject.toml", "requirements.txt"]);
    expect(detection.frameworks).toEqual(expect.arrayContaining(["FastAPI", "Pytest"]));
    expect(detection.testFrameworks).toContain("Pytest");
    expect(detection.commands.test).toBe("pytest");
  });

  it("detects Go modules", () => {
    const root = createTempRepo({
      "go.mod": "module example.com/demo\n\ngo 1.22\n\nrequire github.com/gin-gonic/gin v1.10.0\n",
    });
    const detection = detectProject(root, ["go.mod"]);
    expect(detection.manifests).toContain("go.mod");
    expect(detection.frameworks).toContain("Gin");
    expect(detection.testFrameworks).toContain("Go test");
    expect(detection.commands.test).toBe("go test ./...");
  });

  it("handles a malformed package manifest without throwing", () => {
    const root = createTempRepo({ "package.json": "{ not valid json" });
    const detection = detectProject(root, ["package.json"]);
    expect(detection.packageManager).toBe("npm");
    expect(detection.frameworks).toEqual([]);
  });

  it("detects nested workspace package manifests", () => {
    const root = createTempRepo({
      "packages/web/package.json": JSON.stringify({ dependencies: { react: "19.0.0" } }),
    });
    const detection = detectProject(root, ["packages/web/package.json"]);
    expect(detection.frameworks).toContain("React");
    expect(detection.manifests).toContain("packages/web/package.json");
  });
});
