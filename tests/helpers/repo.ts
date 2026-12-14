import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { FileRecord } from "../../src/types.js";

const roots: string[] = [];

export function writeRepoFiles(root: string, files: Record<string, string>): void {
  for (const [relPath, content] of Object.entries(files)) {
    const absolute = join(root, relPath);
    mkdirSync(dirname(absolute), { recursive: true });
    writeFileSync(absolute, content, "utf8");
  }
}

export function createTempRepo(files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), "archipilot-test-"));
  roots.push(root);
  writeRepoFiles(root, files);
  return root;
}

export function cleanupTempRepos(): void {
  while (roots.length > 0) {
    const root = roots.pop();
    if (root) rmSync(root, { recursive: true, force: true, maxRetries: 3 });
  }
}

export function readRepoFile(root: string, relPath: string): string {
  return readFileSync(join(root, relPath), "utf8");
}

export function makeFileRecord(overrides: Partial<FileRecord> & { relPath: string }): FileRecord {
  return {
    absPath: overrides.relPath,
    language: "typescript",
    size: 100,
    mtimeMs: 1,
    hash: "hash",
    imports: [],
    exports: [],
    symbols: [],
    role: "source",
    isTest: false,
    testAssociation: [],
    flags: {},
    gitStatus: null,
    excerpt: "",
    parseError: false,
    ...overrides,
  };
}

export function typescriptFixture(options: { existingAgents?: boolean } = {}): string {
  const files: Record<string, string> = {
    "package.json": JSON.stringify(
      {
        name: "fixture-app",
        private: true,
        scripts: {
          test: "vitest run",
          lint: "eslint .",
          typecheck: "tsc --noEmit",
        },
        dependencies: {
          next: "^15.0.0",
          react: "^19.0.0",
          "@prisma/client": "^6.0.0",
        },
        devDependencies: {
          prisma: "^6.0.0",
          vitest: "^2.0.0",
          typescript: "^5.6.0",
          eslint: "^9.0.0",
        },
      },
      null,
      2,
    ),
    "tsconfig.json": JSON.stringify(
      { compilerOptions: { strict: true, module: "esnext", target: "es2022" } },
      null,
      2,
    ),
    "src/lib/email.ts": [
      "export async function sendEmail(email: string, apiKey: string): Promise<void> {",
      "  try {",
      '    console.log("sending", email, apiKey);',
      "  } catch (error) {",
      "    console.error(error);",
      "  }",
      "}",
      "",
    ].join("\n"),
    "src/services/invitation-service.ts": [
      'import { sendEmail } from "../lib/email";',
      'const API_KEY = "sk-live-abcdefghijklmnopqrstuvwxyz";',
      "export async function inviteTeamMember(email: string): Promise<void> {",
      "  await sendEmail(email, API_KEY);",
      "}",
      "",
    ].join("\n"),
    "src/app/api/teams/route.ts": [
      'import { NextResponse } from "next/server";',
      'import { inviteTeamMember } from "../../../services/invitation-service";',
      "export async function POST(request: Request) {",
      "  const body = (await request.json()) as { email?: string };",
      '  if (!body.email) return NextResponse.json({ error: "email required" }, { status: 400 });',
      "  await inviteTeamMember(body.email);",
      "  return NextResponse.json({ ok: true });",
      "}",
      "",
    ].join("\n"),
    "src/components/InviteForm.tsx": [
      "export function InviteForm() {",
      '  return <form><input name="email" /></form>;',
      "}",
      "",
    ].join("\n"),
    "tests/invitation-service.test.ts": [
      'import { describe, expect, it } from "vitest";',
      'import { inviteTeamMember } from "../src/services/invitation-service";',
      'describe("inviteTeamMember", () => {',
      '  it("is exported", () => { expect(inviteTeamMember).toBeTypeOf("function"); });',
      "});",
      "",
    ].join("\n"),
    "prisma/schema.prisma": "model TeamInvitation {\n  id String @id\n  email String\n}\n",
    ".gitignore": "node_modules/\ndist/\ncoverage/\n.env\n",
    ".env": "SECRET_TOKEN=do-not-copy-this-value\n",
    "node_modules/pkg/index.js": 'module.exports = "not indexed";\n',
    "dist/bundle.js": 'console.log("not indexed");\n',
    "coverage/out.js": 'console.log("not indexed");\n',
  };
  if (options.existingAgents) {
    files["AGENTS.md"] = "# House rules\n\n- Always use the existing email helper.\n";
  }
  return createTempRepo(files);
}
