import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { archpilotPaths } from "../config/config.js";
import { IndexError } from "../errors.js";
import type { ProjectSummary } from "../types.js";

export function saveSummary(root: string, summary: ProjectSummary): void {
  const path = archpilotPaths(root).summary;
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(summary, null, 2)}\n`, "utf8");
  renameSync(temporary, path);
}

export function loadSummary(root: string): ProjectSummary | null {
  const path = archpilotPaths(root).summary;
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8")) as ProjectSummary;
  } catch (error) {
    throw new IndexError(`The ArchPilot summary is not readable: ${(error as Error).message}`, {
      hint: "Run `archpilot analyze --full` to rebuild the local index.",
    });
  }
}
