import { existsSync, statSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, resolve } from "node:path";
import { toPosixPath } from "../utils/text.js";
import type { GitSummary } from "../types.js";

interface GitResult {
  ok: boolean;
  output: string;
}

function runGit(args: string[], cwd: string): GitResult {
  try {
    const output = execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 5000,
      windowsHide: true,
    });
    return { ok: true, output: output.trim() };
  } catch {
    return { ok: false, output: "" };
  }
}

/**
 * Detect the repository root with Git first and by walking up to `.git` second.
 */
export function findRepositoryRoot(start: string): string | null {
  const absoluteStart = resolve(start);
  const gitRoot = runGit(["rev-parse", "--show-toplevel"], absoluteStart);
  if (gitRoot.ok && gitRoot.output) {
    const candidate = resolve(gitRoot.output);
    if (existsSync(candidate)) return candidate;
  }

  let current = absoluteStart;
  while (true) {
    if (existsSync(resolve(current, ".git"))) return current;
    const parent = dirname(current);
    if (parent === current) return null;
    current = parent;
  }
}

export function isGitAvailable(): boolean {
  return runGit(["--version"], process.cwd()).ok;
}

export function isGitRepository(root: string): boolean {
  return runGit(["rev-parse", "--is-inside-work-tree"], root).output === "true";
}

export function getGitFileStatuses(root: string): Map<string, string> {
  const result = runGit(["status", "--porcelain=v1", "--untracked-files=all"], root);
  const statuses = new Map<string, string>();
  if (!result.ok) return statuses;

  for (const line of result.output.split(/\r?\n/)) {
    if (line.length < 4) continue;
    const status = line.slice(0, 2);
    let filePath = line.slice(3).trim();
    if (filePath.includes(" -> ")) {
      const parts = filePath.split(" -> ");
      filePath = parts[parts.length - 1] ?? filePath;
    }
    filePath = filePath.replace(/^"|"$/g, "");
    if (filePath) statuses.set(toPosixPath(filePath), status);
  }
  return statuses;
}

export function getChangedFiles(root: string): string[] {
  return [...getGitFileStatuses(root).keys()].sort();
}

export function getRecentFiles(root: string): string[] {
  const result = runGit(
    ["log", "-n", "10", "--name-only", "--pretty=format:"],
    root,
  );
  if (!result.ok) return [];
  const files = result.output
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(toPosixPath);
  return [...new Set(files)].slice(0, 25);
}

export function getGitSummary(root: string): GitSummary {
  const repo = runGit(["rev-parse", "--is-inside-work-tree"], root);
  if (!repo.ok || repo.output !== "true") {
    return { available: false, branch: null, recentFiles: [], dirtyFiles: [] };
  }
  const branch = runGit(["branch", "--show-current"], root);
  const statuses = getGitFileStatuses(root);
  return {
    available: true,
    branch: branch.ok && branch.output ? branch.output : null,
    recentFiles: getRecentFiles(root),
    dirtyFiles: [...statuses.keys()].slice(0, 200),
  };
}

export function gitFileExists(root: string, relPath: string): boolean {
  const fullPath = resolve(root, relPath);
  try {
    return existsSync(fullPath) && statSync(fullPath).isFile();
  } catch {
    return false;
  }
}
