import { describe, expect, it } from "vitest";
import { buildWeeklyCsv } from "../src/services/reporting-service";

describe("buildWeeklyCsv", () => {
  it("returns a header row for the weekly report", async () => {
    const csv = await buildWeeklyCsv("2026-W01");
    expect(csv.split("\n")[0]).toContain("week");
  });
});
