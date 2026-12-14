import { describe, expect, it } from "vitest";
import { detectDomainClusters, selectLikelyDomain } from "../../src/ranking/domains.js";
import { interpretTask } from "../../src/task/interpret.js";
import { makeFileRecord } from "../helpers/repo.js";

const files = [
  makeFileRecord({
    relPath: "src/services/auth-service.ts",
    role: "service",
    exports: ["startOAuthLogin"],
    symbols: ["startOAuthLogin"],
    testAssociation: ["tests/auth-service.test.ts"],
  }),
  makeFileRecord({
    relPath: "src/routes/auth.ts",
    role: "route",
    imports: ["../services/auth-service"],
  }),
  makeFileRecord({
    relPath: "tests/auth-service.test.ts",
    role: "test",
    isTest: true,
    symbols: ["startOAuthLogin"],
  }),
  makeFileRecord({
    relPath: "src/services/payment-service.ts",
    role: "service",
    exports: ["chargeCustomer"],
    symbols: ["chargeCustomer"],
  }),
];

describe("domain clustering", () => {
  it("builds an evidence-backed authentication cluster", () => {
    const clusters = detectDomainClusters(files);
    const auth = clusters.find((cluster) => cluster.id === "authentication");
    expect(auth).toBeDefined();
    expect(auth?.files).toEqual(
      expect.arrayContaining([
        "src/services/auth-service.ts",
        "src/routes/auth.ts",
        "tests/auth-service.test.ts",
      ]),
    );
    expect(auth?.confidence).toBe("high");
    expect(auth?.evidence.length).toBeGreaterThan(0);
  });

  it("selects a domain only when the task and repository agree", () => {
    const clusters = detectDomainClusters(files);
    const auth = selectLikelyDomain(interpretTask("Add OAuth login"), clusters);
    expect(auth?.id).toBe("authentication");
    expect(selectLikelyDomain(interpretTask("Improve lunar hydroponics"), clusters)).toBeNull();
  });

  it("does not create a cluster for an unrelated repository", () => {
    const clusters = detectDomainClusters([
      makeFileRecord({ relPath: "src/lib/strings.ts", exports: ["trim"] }),
    ]);
    expect(clusters).toEqual([]);
  });
});
