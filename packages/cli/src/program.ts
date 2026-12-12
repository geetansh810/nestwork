import { Command } from "commander";
import pkg from "../package.json" with { type: "json" };
import { runDaemonProcess, runDown, runUp, type UpOptions } from "./commands/daemon.js";
import { NotAGitRepoError, formatInitReport, runInit } from "./commands/init.js";

// Phase 1 command surface from plan P1.11. Each one is filled in by its own step.
const STUB_COMMANDS: ReadonlyArray<readonly [string, string]> = [
  ["run", "Queue a task"],
  ["status", "Show tasks and agents"],
  ["approve", "Approve a waiting agent or task"],
  ["reject", "Reject a waiting agent or task"],
  ["attach", "Follow a task's agent live"],
  ["mode", "Set the autonomy mode: step, gated or night"],
  ["undo", "Roll a task back to its last checkpoint"],
  ["doctor", "Check claude, git, Node and machine resources"],
  ["dash", "Open the terminal dashboard"],
];

export const NOT_IMPLEMENTED_EXIT_CODE = 1;

function fail(error: unknown): undefined {
  if (!(error instanceof Error)) throw error;
  process.stderr.write(`${error.message}\n`);
  process.exitCode = 1;
  return undefined;
}

export function buildProgram(): Command {
  const program = new Command("owl")
    .description("Run many Claude Code agents in parallel on one machine")
    .version(pkg.version);

  program
    .command("init")
    .description("Set up Nestwork in this repo")
    .option("--json", "print the report as JSON")
    .action((options: { json?: boolean }) => {
      try {
        const report = runInit(process.cwd());
        process.stdout.write(
          `${options.json ? JSON.stringify(report, null, 2) : formatInitReport(report)}\n`,
        );
      } catch (error) {
        if (!(error instanceof NotAGitRepoError)) throw error;
        process.stderr.write(`${error.message}\n`);
        process.exitCode = 1;
      }
    });

  program
    .command("up")
    .description("Start the daemon")
    .option("--max-cpu <percent>", "CPU cap, e.g. 75%")
    .option("--max-ram <size>", "RAM cap, e.g. 12G")
    .option("--max-agents <n>", "most agents at once")
    .option("--pace <mode>", "usage pacing: claude or off")
    .option("--json", "print the report as JSON")
    .action(async (options: UpOptions & { json?: boolean }) => {
      const { json, ...flags } = options;
      const report = await runUp(process.cwd(), flags).catch(fail);
      if (!report) return;
      const text = report.started
        ? `Daemon started (pid ${report.pid}) for ${report.repoRoot}`
        : `Daemon already running (pid ${report.pid}) for ${report.repoRoot}`;
      process.stdout.write(`${json ? JSON.stringify(report, null, 2) : text}\n`);
    });

  program
    .command("down")
    .description("Pause running agents and stop the daemon")
    .option("--json", "print the report as JSON")
    .action(async (options: { json?: boolean }) => {
      const report = await runDown(process.cwd()).catch(fail);
      if (!report) return;
      const text = report.stopped
        ? "Daemon stopped. Queued work stays queued."
        : "No daemon is running.";
      process.stdout.write(`${options.json ? JSON.stringify(report, null, 2) : text}\n`);
    });

  program
    .command("__daemon", { hidden: true })
    .requiredOption("--repo <path>")
    .option("--max-cpu <percent>")
    .option("--max-ram <size>")
    .option("--max-agents <n>")
    .option("--pace <mode>")
    .action(async (options: UpOptions & { repo: string }) => {
      const { repo, ...flags } = options;
      await runDaemonProcess(repo, flags);
    });

  for (const [name, description] of STUB_COMMANDS) {
    program
      .command(name)
      .description(description)
      .allowUnknownOption()
      .allowExcessArguments()
      .action(() => {
        process.stderr.write(`owl ${name}: not built yet\n`);
        process.exitCode = NOT_IMPLEMENTED_EXIT_CODE;
      });
  }

  return program;
}
