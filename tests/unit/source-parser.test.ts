import { describe, expect, it } from "vitest";
import { parseSource } from "../../src/parsers/source.js";

describe("source parser", () => {
  it("extracts TypeScript imports, exports, symbols, and flags", () => {
    const source = [
      'import { NextResponse } from "next/server";',
      'import "./side-effect";',
      'const fs = require("node:fs");',
      "export interface User { id: string }",
      "export async function createUser(): Promise<User> {",
      "  try { return await fetchUser(); } catch (error) { console.error(error); }",
      "}",
      'export { createUser as createAccount };',
      "function fetchUser() { return prisma.user.findFirst(); }",
    ].join("\n");
    const parsed = parseSource(source, "typescript");
    expect(parsed.imports).toContain("next/server");
    expect(parsed.imports).toContain("./side-effect");
    expect(parsed.imports).toContain("node:fs");
    expect(parsed.exports).toContain("User");
    expect(parsed.exports).toContain("createUser");
    expect(parsed.exports).toContain("createAccount");
    expect(parsed.symbols).toContain("fetchUser");
    expect(parsed.flags.tryCatch).toBe(true);
    expect(parsed.flags.consoleLogging).toBe(true);
    expect(parsed.flags.dbAccess).toBe(true);
    expect(parsed.parseError).toBe(false);
  });

  it("extracts Python imports, public symbols, and flags", () => {
    const source = [
      "from fastapi import FastAPI",
      "import sqlalchemy",
      "app = FastAPI()",
      "def create_invite(email: str):",
      "    try:",
      "        return session.query(email)",
      "    except Exception:",
      "        logging.error('failed')",
      "class InviteError(Exception):",
      "    pass",
      "class InternalHelper:",
      "    pass",
    ].join("\n");
    const parsed = parseSource(source, "python");
    expect(parsed.imports).toContain("fastapi");
    expect(parsed.imports).toContain("sqlalchemy");
    expect(parsed.exports).toContain("create_invite");
    expect(parsed.exports).toContain("InviteError");
    expect(parsed.flags.tryCatch).toBe(true);
    expect(parsed.flags.dbAccess).toBe(true);
    expect(parsed.flags.logger).toBe(true);
  });

  it("extracts Go imports and exported symbols", () => {
    const source = [
      "package main",
      "import (",
      '  "encoding/json"',
      '  "net/http"',
      ")",
      'import "log"',
      "func CreateInvite(w http.ResponseWriter) { json.NewEncoder(w).Encode(nil) }",
      "func helper() {}",
      "type Invite struct { Email string }",
    ].join("\n");
    const parsed = parseSource(source, "go");
    expect(parsed.imports).toEqual(expect.arrayContaining(["encoding/json", "net/http", "log"]));
    expect(parsed.exports).toContain("CreateInvite");
    expect(parsed.exports).toContain("Invite");
    expect(parsed.exports).not.toContain("helper");
    expect(parsed.symbols).toContain("helper");
    expect(parsed.flags.jsonResponse).toBe(true);
  });

  it("does not throw on malformed or unsupported input", () => {
    const parsed = parseSource("this is not valid code {{{{", "typescript");
    expect(parsed.parseError).toBe(false);
    expect(Array.isArray(parsed.imports)).toBe(true);
    const unknown = parseSource("hello", "ruby");
    expect(unknown.imports).toEqual([]);
    expect(unknown.parseError).toBe(false);
  });
});
