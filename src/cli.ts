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

function readGlobalFlags(argv: string[]): CommonFlags {
  return {
    json: argv.includes("--json"),
    color: !argv.includes("--no-color") && process.env.NO_COLOR === undefined,
    verbose: argv.includes("--verbose"),
  };
}

function addCommonOptions(command: Command): Command {
  return command
    .option("--verbose", "Show detailed diagnostic output")
    .option("--json", "Return machine-readable output")
    .option("--no-color", "Disable terminal colors");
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
  const flags = readGlobalFlags(process.argv);
  const common: CommonFlags = {
    json: flags.json || optionBoolean(options, "json"),
    color: flags.color && options.color !== false,
    verbose: flags.verbose || optionBoolean(options, "verbose"),
  };

  try {
    const code = await action(options, common);
    if (typeof code === "number") process.exitCode = code;
  } catch (error) {
    const cliError =
      error instanceof CliError
        ? error
        : new CliError(error instanceof Error ? error.message : String(error), { cause: error });
    if (common.json) {
      printJson({
        ok: false,
        error: {
          message: cliError.message,
          hint: cliError.hint,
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
  .description("Repository intelligence and context generation for AI coding agents.")
  .version(VERSION, "--version", "Print the ArchPilot version")
  .configureHelp({ sortSubcommands: true });

addCommonOptions(program);

program
  .command("init")
  .description("Initialize .archipilot in the current repository")
  .option("--force", "Replace the ArchPilot configuration file only")
  .action(async (_options, command: Command) => {
    await execute(command, (options, common) => {
      runInit({
        cwd: process.cwd(),
        force: optionBoolean(options, "force"),
        ...common,
      });
    });
  });

program
  .command("analyze")
  .description("Scan the repository and generate reports")
  .option("--full", "Rescan all eligible files")
  .option("--quiet", "Print only errors and the final result")
  .action(async (_options, command: Command) => {
    await execute(command, (options, common) => {
      runAnalyze({
        cwd: process.cwd(),
        full: optionBoolean(options, "full"),
        quiet: optionBoolean(options, "quiet"),
        ...common,
      });
    });
  });

program
  .command("context")
  .description("Generate focused context for a development task")
  .argument("<task...>", "natural-language task description")
  .option("--max-files <number>", "Maximum number of files to include")
  .option("--stdout", "Print the generated context instead of writing a file")
  .action(async (task: string[], _options, command: Command) => {
    await execute(command, (options, common) => {
      runContext({
        cwd: process.cwd(),
        task: task.join(" "),
        maxFiles: optionString(options, "maxFiles"),
        stdout: optionBoolean(options, "stdout"),
        ...common,
      });
    });
  });

program
  .command("plan")
  .description("Create a change-impact plan without modifying source files")
  .argument("<task...>", "natural-language task description")
  .option("--max-files <number>", "Maximum number of files to include")
  .option("--stdout", "Print the plan instead of writing a file")
  .action(async (task: string[], _options, command: Command) => {
    await execute(command, (options, common) => {
      runPlan({
        cwd: process.cwd(),
        task: task.join(" "),
        maxFiles: optionString(options, "maxFiles"),
        stdout: optionBoolean(options, "stdout"),
        ...common,
      });
    });
  });

program
  .command("verify")
  .description("Check the repository against detected rules")
  .action(async (_options, command: Command) => {
    await execute(command, (_options, common) => {
      const result = runVerify({ cwd: process.cwd(), ...common });
      return result.exitCode;
    });
  });

program
  .command("doctor")
  .description("Check the local ArchPilot installation")
  .action(async (_options, command: Command) => {
    await execute(command, (_options, common) => {
      const result = runDoctor({ cwd: process.cwd(), ...common });
      return result.exitCode;
    });
  });

program.action(() => {
  program.outputHelp();
});

program.parseAsync(process.argv).catch((error: unknown) => {
  process.stderr.write(`Error: ${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
