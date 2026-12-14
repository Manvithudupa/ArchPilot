export interface CliErrorOptions {
  exitCode?: number;
  hint?: string;
  cause?: unknown;
}

/**
 * An error that carries a documented process exit code and an actionable hint.
 */
export class CliError extends Error {
  readonly exitCode: number;
  readonly hint: string | undefined;

  constructor(message: string, options: CliErrorOptions = {}) {
    super(message, options.cause === undefined ? undefined : { cause: options.cause });
    this.name = "CliError";
    this.exitCode = options.exitCode ?? 3;
    this.hint = options.hint;
  }
}

export class ConfigError extends CliError {
  constructor(message: string, options: Omit<CliErrorOptions, "exitCode"> = {}) {
    super(message, { ...options, exitCode: 2 });
    this.name = "ConfigError";
  }
}

export class IndexError extends CliError {
  constructor(message: string, options: Omit<CliErrorOptions, "exitCode"> = {}) {
    super(message, { ...options, exitCode: 2 });
    this.name = "IndexError";
  }
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function errorHint(error: unknown): string | undefined {
  return error instanceof CliError ? error.hint : undefined;
}
