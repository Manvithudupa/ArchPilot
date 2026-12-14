import { describe, expect, it } from "vitest";
import {
  containsLikelySecret,
  isSecretFileName,
  redactText,
  safeExcerpt,
} from "../../src/security/redact.js";
import { slugify } from "../../src/utils/slug.js";

describe("slugify", () => {
  it("creates stable file names from tasks", () => {
    expect(slugify("Add team invitations")).toBe("add-team-invitations");
    expect(slugify("  Refactor the payment service!  ")).toBe("refactor-the-payment-service");
    expect(slugify("Fix: api/v2 login?")).toBe("fix-api-v2-login");
  });

  it("never returns an empty slug", () => {
    expect(slugify("!!!")).toBe("task");
    expect(slugify("")).toBe("task");
  });

  it("limits long slugs to 60 characters", () => {
    expect(slugify("a ".repeat(100)).length).toBeLessThanOrEqual(60);
  });
});

describe("secret redaction", () => {
  it("redacts API keys and tokens", () => {
    const input =
      'const key = "sk-live-abcdefghijklmnopqrstuvwxyz"; // ghp_abcdefghijklmnopqrstuvwxyz123456';
    const output = redactText(input);
    expect(output).not.toContain("sk-live-abcdefghijklmnopqrstuvwxyz");
    expect(output).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz123456");
    expect(output).toContain("[REDACTED");
    expect(containsLikelySecret(input)).toBe(true);
  });

  it("redacts secret assignments and URL credentials", () => {
    const input = [
      'password: "supersecretvalue"',
      'api_key = "another-value"',
      "postgres://user:secretpassword@localhost/db",
    ].join("\n");
    const output = redactText(input);
    expect(output).not.toContain("supersecretvalue");
    expect(output).not.toContain("another-value");
    expect(output).not.toContain("secretpassword");
    expect(output).toContain("[REDACTED]");
  });

  it("redacts private key blocks", () => {
    const input = "-----BEGIN RSA PRIVATE KEY-----\nMIIEabc\n-----END RSA PRIVATE KEY-----";
    expect(redactText(input)).toBe("[REDACTED PRIVATE KEY]");
  });

  it("identifies likely secret files", () => {
    expect(isSecretFileName(".env")).toBe(true);
    expect(isSecretFileName(".env.local")).toBe(true);
    expect(isSecretFileName("id_rsa")).toBe(true);
    expect(isSecretFileName("credentials.json")).toBe(true);
    expect(isSecretFileName("environment.ts")).toBe(false);
    expect(isSecretFileName("src/env.ts")).toBe(false);
  });

  it("returns a short redacted excerpt", () => {
    const excerpt = safeExcerpt(`token = "abcdefghijklmnop"\n${"x".repeat(2000)}`, 100);
    expect(excerpt.length).toBeLessThanOrEqual(100);
    expect(excerpt).not.toContain("abcdefghijklmnop");
  });
});
