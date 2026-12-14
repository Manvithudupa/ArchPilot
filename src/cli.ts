import { Command } from "commander";
import { runAnalyze } from "./commands/analyze.js";
import { runContext } from "./commands/context.js";
import { runDoctor } from "./commands/doctor.js";
import { runInit } from "./commands/init.js";
import { runPlan } from "./commands/plan.js";
import { runVerify } from "./commands/verify.js";
import { CliError } from "./errors.js";
import { createLogger, printJson } from "./output/logger.js";
import { VERSION } from "./version.js";

interface CommonFlags {
  json: boolean;
  color: boolean;
  verbose: boolean;
}

/**
 * Node.js prints an ExperimentalWarning when the node:sqlite fallback loads on
 * some Node.js versions. The fallback is intentional, so keep normal output
 * clean. Other warnings pass through unchanged.
 */
function suppressSqliteExperimentalWarning(): void {
  const original = process.emitWarning.bind(process);
  process.emitWarning = ((warning: string | Error, ...args: unknown[]) => {
    const text = typeof warning === "string" ? warning : warning.message;
    if (/SQLite is an experimental feature/i.test(text)) return;
    return (original as (...parameters: unknown[]) => void)(warning, ...args);
  }) as typeof process.emitWarning;
}

suppressSqliteExperimentalWarning();

function addCommonOptions(command: Command): Command {
  return command
    .option("--json", "Return machine-readable JSON only")
    .option("--no-color", "Disable terminal colors")
    .option("--verbose", "Show detailed diagnostic output and stack traces");
}

function addHelp(command: Command, examples: string[], exitCodes: string[]): Command {
  return command.addHelpText(
    "after",
    [
      "",
      "Examples:",
      ...examples.map((example) => `  ${example}`),
      "",
      "Exit codes:",
      ...exitCodes.map((code) => `  ${code}`),
      "",
      "Environment:",
      "  NO_COLOR=1 disables colors. ArchPilot does not require an API key.",
      "",
    ].join("\n"),
  );
}

function optionString(options: Record<string, unknown>, name: string): string | undefined {
  const value = options[name];
  return typeof value === "string" ? value : undefined;
}

function optionBoolean(options: Record<string, unknown>, name: string): boolean {
  return options[name] === true;
}

async function execute(
  command: Command,
  action: (options: Record<string, unknown>, common: CommonFlags) => void | number,
): Promise<void> {
  const options = command.optsWithGlobals() as Record<string, unknown>;
  const common: CommonFlags = {
    json: optionBoolean(options, "json"),
    color: options.color !== false,
    verbose: optionBoolean(options, "verbose"),
  };

  try {
    const code = await action(options, common);
    if (typeof code === "number") process.exitCode = code;
  } catch (error) {
    const cliError =
      error instanceof CliError
        ? error
        : new CliError(error instanceof Error ? error.message : String(error), {
            exitCode: 3,
            cause: error,
          });
    if (common.json) {
      printJson({
        ok: false,
        error: {
          message: cliError.message,
          hint: cliError.hint ?? null,
          exitCode: cliError.exitCode,
        },
      });
    } else {
      const logger = createLogger(common);
      logger.error(`Error: ${cliError.message}`);
      if (cliError.hint) logger.info(`Hint: ${cliError.hint}`);
      if (common.verbose && error instanceof Error && error.stack) {
        logger.debug(error.stack);
      }
    }
    process.exitCode = cliError.exitCode;
  }
}

const program = new Command();
program
  .name("archpilot")
  .description("Repository intelligence and task context for AI coding agents.")
  .version(VERSION, "--version", "Print the ArchPilot version")
  .configureHelp({ sortSubcommands: true })
  .showHelpAfterError("Run `archpilot --help` for usage.");

addCommonOptions(program);

const commonExitCodes = [
  "0  success",
  "1  validation or verification findings",
  "2  invalid configuration, input, or environment",
  "3  unexpected internal error",
];

const initCommand = addHelp(
  addCommonOptions(
    program
      .command("init")
      .description("Initialize .archpilot in the current repository")
      .option("--force", "Replace the ArchPilot configuration file only"),
  ),
  ["archpilot init", "archpilot init --force --json"],
  commonExitCodes,
).action(async (_options, command: Command) => {
  await execute(command, (options, common) => {
    runInit({
      cwd: process.cwd(),
      force: optionBoolean(options, "force"),
      ...common,
    });
  });
});

const analyzeCommand = addHelp(
  addCommonOptions(
    program
      .command("analyze")
      .description("Scan the repository, build the local index, and write reports")
      .option("--full", "Rescan all eligible files instead of reusing unchanged files")
      .option("--quiet", "Print only errors and the final result")
      .option("--write-agents", "Write or update the generated AGENTS.md at the repository root"),
  ),
  ["archpilot analyze", "archpilot analyze --full", "archpilot analyze --write-agents"],
  commonExitCodes,
).action(async (_options, command: Command) => {
  await execute(command, (options, common) => {
    runAnalyze({
      cwd: process.cwd(),
      full: optionBoolean(options, "full"),
      quiet: optionBoolean(options, "quiet"),
      writeAgents: optionBoolean(options, "writeAgents"),
      ...common,
    });
  });
});

const contextCommand = addHelp(
  addCommonOptions(
    program
      .command("context")
      .description("Generate focused, confidence-labeled context for a development task")
      .argument("<task...>", "natural-language task description")
      .option("--max-files <number>", "Maximum number of files to include (1-200)")
      .option("--stdout", "Print the generated context instead of writing a file")
      .option(
        "--include-low-confidence",
        "Include files below the relevance threshold and label them as low confidence",
      ),
  ),
  [
    'archpilot context "Add OAuth login"',
    'archpilot context "Add team invitations" --stdout',
    'archpilot context "Add input validation" --include-low-confidence',
  ],
  commonExitCodes,
).action(async (task: string[], _options, command: Command) => {
  await execute(command, (options, common) => {
    runContext({
      cwd: process.cwd(),
      task: task.join(" "),
      maxFiles: optionString(options, "maxFiles"),
      stdout: optionBoolean(options, "stdout"),
      includeLowConfidence: optionBoolean(options, "includeLowConfidence"),
      ...common,
    });
  });
});

const planCommand = addHelp(
  addCommonOptions(
    program
      .command("plan")
      .description("Create an estimated change-impact plan without modifying source files")
      .argument("<task...>", "natural-language task description")
      .option("--max-files <number>", "Maximum number of files to include (1-200)")
      .option("--stdout", "Print the plan instead of writing a file")
      .option(
        "--include-low-confidence",
        "Include files below the relevance threshold and label them as low confidence",
      ),
  ),
  [
    'archpilot plan "Refactor the payment service"',
    'archpilot plan "Add team invitations" --stdout',
  ],
  commonExitCodes,
).action(async (task: string[], _options, command: Command) => {
  await execute(command, (options, common) => {
    runPlan({
      cwd: process.cwd(),
      task: task.join(" "),
      maxFiles: optionString(options, "maxFiles"),
      stdout: optionBoolean(options, "stdout"),
      includeLowConfidence: optionBoolean(options, "includeLowConfidence"),
      ...common,
    });
  });
});

const verifyCommand = addHelp(
  addCommonOptions(
    program.command("verify").description("Check the repository against detected rules"),
  ),
  ["archpilot verify", "archpilot verify --json"],
  [
    "0  no error findings",
    "1  one or more error findings",
    "2  invalid configuration or environment",
    "3  unexpected internal error",
  ],
).action(async (_options, command: Command) => {
  await execute(command, (_options, common) => {
    const result = runVerify({ cwd: process.cwd(), ...common });
    return result.exitCode;
  });
});

const doctorCommand = addHelp(
  addCommonOptions(
    program.command("doctor").description("Check the local ArchPilot installation and environment"),
  ),
  ["archpilot doctor", "archpilot doctor --json"],
  [
    "0  no error checks failed",
    "1  one or more error checks failed",
    "2  invalid configuration or environment",
    "3  unexpected internal error",
  ],
).action(async (_options, command: Command) => {
  await execute(command, (_options, common) => {
    const result = runDoctor({ cwd: process.cwd(), ...common });
    return result.exitCode;
  });
});

// Keep references so the help text is registered for every command.
void initCommand;
void analyzeCommand;
void contextCommand;
void planCommand;
void verifyCommand;
void doctorCommand;

program.action(() => {
  program.outputHelp();
});

program.parseAsync(process.argv).catch((error: unknown) => {
  process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 3;
});
