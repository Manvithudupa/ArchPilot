import chalk from "chalk";

export interface LoggerOptions {
  json?: boolean;
  quiet?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export interface Logger {
  info(message: string): void;
  success(message: string): void;
  warn(message: string): void;
  error(message: string): void;
  debug(message: string): void;
  raw(message: string): void;
}

export function createLogger(options: LoggerOptions = {}): Logger {
  const useColor =
    options.color !== false &&
    process.env.NO_COLOR === undefined &&
    process.env.TERM !== "dumb";
  if (!useColor) chalk.level = 0;

  const write = (message: string): void => {
    process.stdout.write(`${message}\n`);
  };
  const writeError = (message: string): void => {
    process.stderr.write(`${message}\n`);
  };

  return {
    info(message) {
      if (options.json) return;
      write(message);
    },
    success(message) {
      if (options.json) return;
      write(useColor ? chalk.green(message) : message);
    },
    warn(message) {
      writeError(options.json ? message : useColor ? chalk.yellow(message) : message);
    },
    error(message) {
      writeError(options.json ? message : useColor ? chalk.red(message) : message);
    },
    debug(message) {
      if (!options.verbose || options.json) return;
      write(useColor ? chalk.gray(message) : message);
    },
    raw(message) {
      write(message);
    },
  };
}

export function printJson(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value, null, 2)}\n`);
}
