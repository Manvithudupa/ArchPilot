const PRIVATE_KEY_BLOCK =
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

const TOKEN_PATTERNS: RegExp[] = [
  /\b(?:sk|rk|pk)[-_](?:live|test|ant)?[-_A-Za-z0-9]{10,}\b/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}\b/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}=*/gi,
  /\bnpm_[A-Za-z0-9]{20,}\b/g,
];

const SECRET_ASSIGNMENT =
  /((?:api[_-]?key|secret|token|password|passwd|pwd|access[_-]?key|client[_-]?secret|private[_-]?key)\s*[:=]\s*)(["']?)([^\s"',;]{6,})(\2)/gi;

const URL_CREDENTIALS = /(:\/\/[^:/\s]+:)([^@\s/]+)(@)/g;

const SECRET_FILE_PATTERNS: RegExp[] = [
  /^\.env(?:\..+)?$/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^id_(?:rsa|dsa|ecdsa|ed25519)(?:\.pub)?$/i,
  /\.(?:pem|key|p12|pfx|keystore)$/i,
  /^credentials(?:\.json)?$/i,
  /^secrets?(?:\..+)?$/i,
];

/**
 * Strong, string-level redaction. This is a heuristic, not a guarantee.
 */
export function redactText(input: string): string {
  let output = input;
  output = output.replace(PRIVATE_KEY_BLOCK, "[REDACTED PRIVATE KEY]");
  for (const pattern of TOKEN_PATTERNS) {
    output = output.replace(pattern, "[REDACTED TOKEN]");
  }
  output = output.replace(SECRET_ASSIGNMENT, (_match, prefix: string, quote: string) => {
    return `${prefix}${quote}[REDACTED]${quote}`;
  });
  output = output.replace(
    URL_CREDENTIALS,
    (_match, prefix: string, _secret: string, at: string) => {
      return `${prefix}[REDACTED]${at}`;
    },
  );
  return output;
}

export function containsLikelySecret(input: string): boolean {
  return redactText(input) !== input;
}

export function isSecretFileName(fileName: string): boolean {
  const base = fileName.split(/[\\/]/).pop() ?? fileName;
  return SECRET_FILE_PATTERNS.some((pattern) => pattern.test(base));
}

/**
 * Return a short, secret-redacted excerpt for local text matching only.
 * The excerpt is never sent to a provider by ArchPilot.
 */
export function safeExcerpt(content: string, limit = 800): string {
  return redactText(content).replace(/\s+/g, " ").trim().slice(0, limit);
}
