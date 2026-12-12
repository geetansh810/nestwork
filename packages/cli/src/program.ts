import { Command } from "commander";
import pkg from "../package.json" with { type: "json" };
import { NotAGitRepoError, formatInitReport, runInit } from "./commands/init.js";

// Phase 1 command surface from plan P1.11. Each one is filled in by its own step.
const STUB_COMMANDS: ReadonlyArray<readonly [string, string]> = [
  ["up", "Start the daemon"],
  ["down", "Stop the daemon"],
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
