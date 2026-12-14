import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { redactText } from "../security/redact.js";
import type { AgentRuleFile } from "../types.js";
import { toPosixPath } from "../utils/text.js";

export const AGENT_FILE_CANDIDATES = [
  "AGENTS.md",
  "CLAUDE.md",
  "GEMINI.md",
  ".cursorrules",
  ".windsurfrules",
  ".github/copilot-instructions.md",
];

const MAX_AGENT_FILE_BYTES = 200_000;

export function listAgentFiles(root: string): string[] {
  const found: string[] = [];
  for (const candidate of AGENT_FILE_CANDIDATES) {
    if (existsSync(join(root, candidate))) found.push(candidate);
  }
  const cursorRulesDir = join(root, ".cursor", "rules");
  if (existsSync(cursorRulesDir)) {
    try {
      const entries = readdirSync(cursorRulesDir, { withFileTypes: true })
        .filter((entry) => entry.isFile() && /\.(?:mdc|md)$/i.test(entry.name))
        .map((entry) => toPosixPath(`.cursor/rules/${entry.name}`))
        .sort();
      found.push(...entries);
    } catch {
      // Optional directory: permission errors must not break analysis.
    }
  }
  return found;
}

function extractRules(content: string): string[] {
  const rules: string[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    if (line.startsWith("#")) continue;
    const cleaned = line
      .replace(/^[-*+]\s+/, "")
      .replace(/^\d+[.)]\s+/, "")
      .trim();
    if (cleaned.length < 8 || cleaned.length > 300) continue;
    if (/^```/.test(cleaned) || /^<\/?[a-z]/.test(cleaned)) continue;
    rules.push(redactText(cleaned));
    if (rules.length >= 15) break;
  }
  return rules;
}

export function readAgentRules(root: string, files?: string[]): AgentRuleFile[] {
  const candidates = files ?? listAgentFiles(root);
  const result: AgentRuleFile[] = [];
  for (const relPath of candidates) {
    const absolute = join(root, relPath);
    try {
      if (!existsSync(absolute)) continue;
      if (statSync(absolute).size > MAX_AGENT_FILE_BYTES) {
        result.push({
          file: relPath,
          rules: ["File is too large to summarize safely; review it manually."],
        });
        continue;
      }
      const rules = extractRules(readFileSync(absolute, "utf8"));
      if (rules.length > 0) result.push({ file: relPath, rules });
    } catch {
      result.push({ file: relPath, rules: ["File could not be read; review it manually."] });
    }
  }
  return result;
}
