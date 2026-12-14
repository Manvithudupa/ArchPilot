import { describe, expect, it } from "vitest";
import { interpretTask } from "../../src/task/interpret.js";

describe("task interpretation", () => {
  it("extracts action, domain, concepts, artifacts, and constraints", () => {
    const result = interpretTask("Add OAuth login without changing the existing session API");
    expect(result.action).toBe("add");
    expect(result.domains).toContain("authentication");
    expect(result.concepts).toEqual(expect.arrayContaining(["oauth", "login", "session"]));
    expect(result.artifacts).toEqual(
      expect.arrayContaining(["route", "service", "provider", "test"]),
    );
    expect(result.constraints[0]?.kind).toBe("preserve-api");
    expect(result.constraints[0]?.text).toMatch(/session API/i);
    expect(result.confidence).toMatch(/medium|high/);
    expect(result.ambiguity).toEqual([]);
  });

  it("recognizes a fix and a permission domain", () => {
    const result = interpretTask("Fix a user permission bug");
    expect(result.action).toBe("fix");
    expect(result.domains).toContain("authentication");
    expect(result.concepts).toContain("permission");
  });

  it("recognizes a migration action and artifact", () => {
    const result = interpretTask("Add a database migration");
    expect(result.action).toBe("migrate");
    expect(result.domains).toContain("database");
    expect(result.artifacts).toContain("migration");
  });

  it("does not invent a domain for an unrelated task", () => {
    const result = interpretTask("Improve lunar habitat hydroponics");
    expect(result.domains).toEqual([]);
    expect(result.ambiguity.length).toBeGreaterThan(0);
    expect(result.confidence).toBe("low");
  });

  it("keeps a clear invitation task in one domain", () => {
    const result = interpretTask("Add team invitations");
    expect(result.domains).toEqual(["invitations"]);
    expect(result.artifacts).toEqual(expect.arrayContaining(["route", "service", "model", "test"]));
  });

  it("does not treat a WebSocket task as authentication", () => {
    const result = interpretTask("Add WebSocket support for live cursors");
    expect(result.domains).toEqual([]);
  });
});
