import type { Language } from "../types.js";

export interface ParsedSource {
  imports: string[];
  exports: string[];
  symbols: string[];
  flags: Record<string, boolean>;
  parseError: boolean;
}

interface MutableParse {
  imports: Set<string>;
  exports: Set<string>;
  symbols: Set<string>;
  flags: Record<string, boolean>;
}

function addMatches(target: Set<string>, content: string, regex: RegExp, group = 1): void {
  for (const match of content.matchAll(regex)) {
    const value = match[group];
    if (value) target.add(value);
  }
}

function setFlag(flags: Record<string, boolean>, name: string, condition: boolean): void {
  if (condition) flags[name] = true;
}

function parseJavaScript(content: string, parsed: MutableParse): void {
  addMatches(
    parsed.imports,
    content,
    /(?:^|\n)\s*(?:import|export)\s+[^;'"]*?\s+from\s*["']([^"']+)["']/g,
  );
  addMatches(parsed.imports, content, /(?:^|\n)\s*import\s*["']([^"']+)["']/g);
  addMatches(parsed.imports, content, /\brequire\(\s*["']([^"']+)["']\s*\)/g);
  addMatches(parsed.imports, content, /\bimport\(\s*["']([^"']+)["']\s*\)/g);

  addMatches(
    parsed.exports,
    content,
    /export\s+(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function|class|const|let|var|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g,
  );
  addMatches(parsed.exports, content, /export\s+default\s+([A-Za-z_$][\w$]*)/g);
  for (const match of content.matchAll(/export\s*\{([^}]*)\}/g)) {
    const group = match[1] ?? "";
    for (const part of group.split(",")) {
      const section = part.trim().split(/\s+as\s+/);
      const name = (section[1] ?? section[0])?.trim();
      if (name && /^[A-Za-z_$][\w$]*$/.test(name)) parsed.exports.add(name);
    }
  }

  addMatches(
    parsed.symbols,
    content,
    /(?:^|\n)\s*(?:export\s+)?(?:default\s+)?(?:declare\s+)?(?:async\s+)?(?:function|class|interface|type|enum)\s+([A-Za-z_$][\w$]*)/g,
  );
  addMatches(
    parsed.symbols,
    content,
    /(?:^|\n)\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)/g,
  );

  setFlag(parsed.flags, "tryCatch", /\btry\s*\{[\s\S]*?\bcatch\s*(?:\(|\{)/.test(content));
  setFlag(parsed.flags, "customError", /class\s+[A-Za-z_$][\w$]*Error\b/.test(content));
  setFlag(
    parsed.flags,
    "consoleLogging",
    /\bconsole\.(?:log|error|warn|info|debug)\s*\(/.test(content),
  );
  setFlag(
    parsed.flags,
    "logger",
    /\b(?:logger|log|pino|winston)\.(?:info|error|warn|debug)\s*\(/.test(content),
  );
  setFlag(
    parsed.flags,
    "validation",
    /\b(?:zod|z\.object|joi|yup|class-validator|express-validator)\b/.test(content),
  );
  setFlag(
    parsed.flags,
    "jsonResponse",
    /NextResponse\.json\s*\(|NextResponse\.redirect\s*\(|\bres\.(?:status\([^)]*\)\.)?json\s*\(|jsonResponse\s*\(|@nestjs\/(?:common|core)/.test(
      content,
    ),
  );
  setFlag(
    parsed.flags,
    "dbAccess",
    /\bprisma\.|@prisma\/client|\bdrizzle\b|\btypeorm\b|\bmongoose\b|\bknex\b|new\s+Pool\s*\(|\bsql`/.test(
      content,
    ),
  );
  setFlag(parsed.flags, "httpClient", /\bfetch\s*\(|\baxios\./.test(content));
  setFlag(
    parsed.flags,
    "decorators",
    /@(?:Controller|Injectable|Module|Get|Post|Put|Delete)\s*\(/.test(content),
  );
}

function parsePython(content: string, parsed: MutableParse): void {
  addMatches(parsed.imports, content, /^\s*from\s+([A-Za-z_][\w.]*)\s+import\b/gm);
  addMatches(parsed.imports, content, /^\s*import\s+([A-Za-z_][\w.]*)/gm);
  addMatches(parsed.symbols, content, /^(?:async\s+)?def\s+([A-Za-z_]\w*)/gm);
  addMatches(parsed.symbols, content, /^class\s+([A-Za-z_]\w*)/gm);
  for (const symbol of parsed.symbols) {
    if (!symbol.startsWith("_")) parsed.exports.add(symbol);
  }
  setFlag(parsed.flags, "tryCatch", /\btry\s*:[\s\S]*?\bexcept\b/.test(content));
  setFlag(parsed.flags, "customError", /class\s+\w*Error\s*\(/.test(content));
  setFlag(parsed.flags, "logger", /\b(?:logging|logger)\.\w+\(|getLogger\s*\(/.test(content));
  setFlag(parsed.flags, "validation", /\b(?:pydantic|BaseModel|Field|validator)\b/.test(content));
  setFlag(
    parsed.flags,
    "jsonResponse",
    /JSONResponse\s*\(|jsonify\s*\(|JsonResponse\s*\(|@app\.(?:get|post|put|delete)|@router\.(?:get|post|put|delete)/.test(
      content,
    ),
  );
  setFlag(
    parsed.flags,
    "dbAccess",
    /\bsession\.|\.objects\.|SQLAlchemy|sqlalchemy|\.execute\s*\(|\.query\s*\(/.test(content),
  );
  setFlag(parsed.flags, "httpClient", /\brequests\.|httpx\.|aiohttp\./.test(content));
}

function parseGo(content: string, parsed: MutableParse): void {
  let inImportBlock = false;
  for (const line of content.split(/\r?\n/)) {
    if (/^\s*import\s*\(/.test(line)) {
      inImportBlock = true;
      continue;
    }
    if (inImportBlock && /^\s*\)/.test(line)) {
      inImportBlock = false;
      continue;
    }
    if (inImportBlock) {
      const blockMatch = /"([^"]+)"/.exec(line);
      if (blockMatch?.[1]) parsed.imports.add(blockMatch[1]);
      continue;
    }
    const singleMatch = /^\s*import\s+(?:\w+\s+)?"([^"]+)"/.exec(line);
    if (singleMatch?.[1]) parsed.imports.add(singleMatch[1]);
  }
  addMatches(parsed.symbols, content, /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/gm);
  addMatches(parsed.symbols, content, /^type\s+([A-Za-z_]\w*)/gm);
  addMatches(parsed.symbols, content, /^(?:var|const)\s+([A-Za-z_]\w*)/gm);
  for (const symbol of parsed.symbols) {
    if (/^[A-Z]/.test(symbol)) parsed.exports.add(symbol);
  }
  setFlag(parsed.flags, "tryCatch", /if\s+err\s*!=\s*nil/.test(content));
  setFlag(parsed.flags, "logger", /\b(?:log|slog)\.\w+\(/.test(content));
  setFlag(parsed.flags, "dbAccess", /sql\.Open|database\/sql|gorm\.|pgx\./.test(content));
  setFlag(parsed.flags, "jsonResponse", /json\.NewEncoder|c\.JSON\(|json\.Marshal/.test(content));
}

function limit(values: Iterable<string>, max: number): string[] {
  return [...values].sort((a, b) => a.localeCompare(b)).slice(0, max);
}

export function parseSource(content: string, language: Language): ParsedSource {
  const parsed: MutableParse = {
    imports: new Set(),
    exports: new Set(),
    symbols: new Set(),
    flags: {},
  };
  try {
    if (language === "typescript" || language === "javascript") {
      parseJavaScript(content, parsed);
    } else if (language === "python") {
      parsePython(content, parsed);
    } else if (language === "go") {
      parseGo(content, parsed);
    }
  } catch {
    return { imports: [], exports: [], symbols: [], flags: {}, parseError: true };
  }

  return {
    imports: limit(parsed.imports, 100),
    exports: limit(parsed.exports, 100),
    symbols: limit(parsed.symbols, 200),
    flags: parsed.flags,
    parseError: false,
  };
}
