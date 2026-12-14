import { CliError } from "../errors.js";
import { createLogger, printJson } from "../output/logger.js";
import {
  appendFeedback,
  buildFeedbackExport,
  createFeedbackEvent,
  latestContextSnapshot,
  readFeedback,
  snapshotForTask,
  writeFeedbackExport,
  type FeedbackKind,
} from "../feedback/store.js";
import { toPosixPath } from "../utils/text.js";
import { openProject } from "./shared.js";

export interface FeedbackOptions {
  cwd: string;
  kind: FeedbackKind | "export";
  task?: string;
  category?: string;
  includePaths?: boolean;
  stdout?: boolean;
  json?: boolean;
  color?: boolean;
  verbose?: boolean;
}

export interface FeedbackResult {
  ok: true;
  action: "recorded" | "exported";
  path: string;
  events: number;
  message: string;
}

export function runFeedback(options: FeedbackOptions): FeedbackResult {
  const logger = createLogger(options);
  const project = openProject(options.cwd);
  try {
    if (options.kind === "export") {
      const events = readFeedback(project.root);
      const data = buildFeedbackExport(events, { includePaths: options.includePaths === true });
      if (options.stdout) {
        logger.raw(JSON.stringify(data, null, 2));
        return {
          ok: true,
          action: "exported",
          path: "",
          events: events.length,
          message: "Feedback export printed to stdout.",
        };
      }
      const path = writeFeedbackExport(project.root, data);
      const relative = toPosixPath(path.slice(project.root.length + 1));
      const result: FeedbackResult = {
        ok: true,
        action: "exported",
        path: relative,
        events: events.length,
        message:
          "Feedback exported locally. No data was sent anywhere. File paths are hashed by default.",
      };
      if (options.json) printJson(result);
      else {
        logger.success(result.message);
        logger.info(`Events: ${events.length}`);
        logger.info(`Written to: ${relative}`);
      }
      return result;
    }

    const snapshot = options.task
      ? snapshotForTask(project.root, options.task)
      : latestContextSnapshot(project.root);
    if (!snapshot) {
      throw new CliError("No context snapshot was found for feedback.", {
        exitCode: 2,
        hint: 'Run `archpilot context "your task"` first, then record feedback.',
      });
    }
    const event = createFeedbackEvent(options.kind, snapshot, options.category);
    const path = appendFeedback(project.root, event);
    const relative = toPosixPath(path.slice(project.root.length + 1));
    const result: FeedbackResult = {
      ok: true,
      action: "recorded",
      path: relative,
      events: readFeedback(project.root).length,
      message: "Feedback saved locally. No data was sent anywhere.",
    };
    if (options.json) printJson(result);
    else {
      logger.success(result.message);
      logger.info(`Task: ${snapshot.task}`);
      logger.info(`Selected files: ${event.selected.length}`);
      logger.info(`Stored in: ${relative}`);
      logger.info("Export later with `archpilot feedback export`.");
    }
    return result;
  } finally {
    project.index.close();
  }
}
