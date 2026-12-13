import { Command } from "commander";
import pkg from "../package.json" with { type: "json" };
import {
  runApprove,
  runMode,
  runPause,
  runRedo,
  runReject,
  runResume,
  runStep,
  runUndo,
} from "./commands/control.js";
import { runAttach } from "./commands/attach.js";
import { RpcClient, serveJournalMcp, socketPath } from "@nestwork/daemon";
import { runIntake, type IntakeOptions } from "./commands/intake.js";
import { runNotify, type NotifyOptions } from "./commands/notify.js";
import { runGolden, runHealth, type GoldenOptions } from "./commands/golden.js";
import { runJournal } from "./commands/journal.js";
import { runMerge } from "./commands/merge.js";
import { runTranscript } from "./commands/replay.js";
import { runDaemonProcess, runDown, runUp, type UpOptions } from "./commands/daemon.js";
import { runDoctor } from "./commands/doctor.js";
import { findRepoRoot, formatInitReport, runInit } from "./commands/init.js";
import { existsSync } from "node:fs";
import { configPath } from "@nestwork/core";
import { formatUpgrades, upgradePipelines } from "./commands/upgrade-pipelines.js";
import { runEject } from "./commands/library.js";
import { runRun, type RunOptions } from "./commands/run.js";
import { runStatus } from "./commands/status.js";
import { CliError, EXIT, ok, type CommandResult } from "./result.js";

/** Prints a command's answer (text, or JSON with `--json`) and sets the exit code. Errors become one plain sentence. */
async function execute(json: boolean | undefined, fn: () => Promise<CommandResult>): Promise<void> {
  try {
    const result = await fn();
    const body = json ? JSON.stringify(result.data, null, 2) : result.text;
    if (body) process.stdout.write(`${body}\n`);
    process.exitCode = result.exitCode;
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    const message = process.env["NESTWORK_DEBUG"] ? (error.stack ?? error.message) : error.message;
    process.stderr.write(`${json ? JSON.stringify({ error: error.message }) : message}\n`);
    process.exitCode = EXIT.error;
  }
}

async function openDash(
  o: { demo?: boolean; ascii?: boolean; mascot?: boolean; theme?: string },
  start: boolean,
): Promise<void> {
  const theme = o.theme ?? "auto";
  if (!["dark", "light", "contrast", "auto"].includes(theme))
    throw new CliError("--theme must be dark, light, contrast or auto");
  // Loaded on demand: the other commands should not pay for React and Ink.
  const { runDash } = await import("@nestwork/tui");
  await runDash({
    cwd: process.cwd(),
    theme: theme as "dark" | "light" | "contrast" | "auto",
    start,
    ...(o.demo && { demo: true }),
    ...(o.ascii && { ascii: true }),
    ...(o.mascot === false && { noMascot: true }),
  });
}

export function buildProgram(): Command {
  const program = new Command("owl")
    .description("Run many Claude Code agents in parallel on one machine")
    .version(pkg.version);
  const cwd = () => process.cwd();
  const jsonFlag = "print the answer as JSON, for scripts";

  const dashOptions = (command: Command) =>
    command
      .option("--demo", "draw the sample story from the designs, without a daemon")
      .option("--ascii", "use plain ASCII symbols and borders")
      .option("--no-mascot", "no Owlly animation")
      .option("--theme <name>", "dark, light, contrast or auto");

  /** The start page, or what to do first when this repo is not set up. */
  dashOptions(program).action(
    (o: { demo?: boolean; ascii?: boolean; mascot?: boolean; theme?: string }) =>
      execute(false, async () => {
        if (!o.demo) {
          const root = (() => {
            try {
              return findRepoRoot(cwd());
            } catch {
              throw new CliError("Run owl inside a git repo. Use owl --help to see every command.");
            }
          })();
          if (!existsSync(configPath(root))) {
            return ok(
              "Nestwork is not set up in this repo yet.\nRun: owl init\nThen: owl up, and owl to come back here.",
              { initialised: false },
            );
          }
        }
        if (!process.stdout.isTTY)
          throw new CliError("The start page needs a terminal. Try owl status, or owl --help.");
        await openDash(o, true);
        return ok("", {});
      }),
  );

  program
    .command("init")
    .description("Set up Nestwork in this repo")
    .option("--upgrade", "add to the repo's pipeline files what newer versions introduced")
    .option("--json", jsonFlag)
    .action((o: { upgrade?: boolean; json?: boolean }) =>
      execute(o.json, async () => {
        if (o.upgrade) {
          const upgrades = upgradePipelines(findRepoRoot(cwd()));
          return ok(formatUpgrades(upgrades), { upgrades });
        }
        const report = runInit(cwd());
        return ok(formatInitReport(report), report);
      }),
    );

  program
    .command("up")
    .description("Start the daemon")
    .option("--max-cpu <percent>", "CPU cap, e.g. 75%")
    .option("--max-ram <size>", "RAM cap, e.g. 12G")
    .option("--max-agents <n>", "most agents at once")
    .option("--pace <mode>", "usage pacing: claude or off")
    .option("--json", jsonFlag)
    .action((o: UpOptions & { json?: boolean }) =>
      execute(o.json, async () => {
        const flags = { ...o };
        delete flags.json;
        const report = await runUp(cwd(), flags);
        const verb = report.started ? "started" : "already running";
        return ok(`Daemon ${verb} (pid ${report.pid}) for ${report.repoRoot}`, report);
      }),
    );

  program
    .command("down")
    .description("Pause running agents and stop the daemon")
    .option("--json", jsonFlag)
    .action((o: { json?: boolean }) =>
      execute(o.json, async () => {
        const report = await runDown(cwd());
        return ok(
          report.stopped ? "Daemon stopped. Queued work stays queued." : "No daemon is running.",
          report,
        );
      }),
    );

  program
    .command("run [task]")
    .description('Queue a task: owl run "Add dark mode", or owl run --from tasks.md')
    .option("--from <file>", "queue every item of a Markdown list")
    .option("--track <track>", "feature, bugfix, hotfix or quick")
    .option("--priority <n>", "higher starts first")
    .option("--night", "start only inside the night-shift window")
    .option("--model <model>", "use this model for every step; the router leaves it alone")
    .option("--after <id...>", "start only after these task ids are done")
    .option("--files <list>", "comma-separated files the task will touch")
    .option("--json", jsonFlag)
    .action((task: string | undefined, o: RunOptions & { json?: boolean }) =>
      execute(o.json, () => runRun(cwd(), task, o)),
    );

  program
    .command("status")
    .description("Show tasks, agents and what waits on you")
    .option("--json", jsonFlag)
    .action((o: { json?: boolean }) => execute(o.json, () => runStatus(cwd())));

  for (const [name, description, fn] of [
    ["approve", "Approve what an agent or task is waiting on", runApprove],
    ["next", "Same as approve: let a task go on to its next step", runApprove],
  ] as const) {
    program
      .command(`${name} <target>`)
      .description(description)
      .option("--json", jsonFlag)
      .action((target: string, o: { json?: boolean }) => execute(o.json, () => fn(cwd(), target)));
  }

  program
    .command("reject <target>")
    .description("Reject what an agent or task is waiting on, with feedback")
    .option("--feedback <text>", "what to change; the step runs again with it")
    .option("--json", jsonFlag)
    .action((target: string, o: { feedback?: string; json?: boolean }) =>
      execute(o.json, () => runReject(cwd(), target, o.feedback)),
    );

  program
    .command("redo <task> [step]")
    .description("Run a task again from a step (default: its current one)")
    .option("--json", jsonFlag)
    .action((task: string, step: string | undefined, o: { json?: boolean }) =>
      execute(o.json, () => runRedo(cwd(), task, step)),
    );

  program
    .command("step <task>")
    .description("Make a task stop after every step; owl next lets it take one")
    .option("--off", "go back to the daemon's usual mode")
    .option("--json", jsonFlag)
    .action((task: string, o: { off?: boolean; json?: boolean }) =>
      execute(o.json, () => runStep(cwd(), task, Boolean(o.off))),
    );

  for (const track of ["bugfix", "hotfix"] as const) {
    program
      .command(`${track} <task>`)
      .description(`Queue a task on the ${track} track`)
      .option("--json", jsonFlag)
      .action((task: string, o: { json?: boolean }) =>
        execute(o.json, () => runRun(cwd(), task, { track })),
      );
  }

  program
    .command("attach <task>")
    .description("Follow a task live (Ctrl-C to leave it running)")
    .option("--no-follow", "print the latest events and exit")
    .option("--json", jsonFlag)
    .action((task: string, o: { follow?: boolean; json?: boolean }) =>
      execute(o.json, () => runAttach(cwd(), task, o)),
    );

  program
    .command("mode <mode>")
    .description("Set the autonomy mode: step, gated or night")
    .option("--json", jsonFlag)
    .action((mode: string, o: { json?: boolean }) => execute(o.json, () => runMode(cwd(), mode)));

  for (const [name, description, fn] of [
    ["pause", "Pause a task; a running agent keeps its session", runPause],
    ["resume", "Put a paused task back in the queue", runResume],
    ["undo", "Take a task's worktree back one checkpoint", runUndo],
  ] as const) {
    program
      .command(`${name} <task>`)
      .description(description)
      .option("--json", jsonFlag)
      .action((task: string, o: { json?: boolean }) => execute(o.json, () => fn(cwd(), task)));
  }

  program
    .command("eject <name>")
    .description("Copy a built-in agent or skill into .claude/ so the repo's own version wins")
    .option("--skill", "the name is a skill, not an agent")
    .option("--force", "overwrite a file that is already there")
    .option("--json", jsonFlag)
    .action((name: string, o: { skill?: boolean; force?: boolean; json?: boolean }) =>
      execute(o.json, async () => runEject(cwd(), name, o)),
    );

  program
    .command("doctor")
    .description("Check claude, git, Node and this machine")
    .option("--json", jsonFlag)
    .action((o: { json?: boolean }) => execute(o.json, () => runDoctor(cwd())));

  dashOptions(program.command("dash").description("Open the terminal dashboard")).action(
    (o: { demo?: boolean; ascii?: boolean; mascot?: boolean; theme?: string }) =>
      execute(false, async () => {
        await openDash(o, false);
        return ok("", {});
      }),
  );

  program
    .command("merge [task]")
    .description(
      "Show the merge queue; --queue rebases, checks and lands finished branches in order",
    )
    .option("--queue", "land everything that is waiting")
    .option("--json", jsonFlag)
    .action((task: string | undefined, o: { json?: boolean; queue?: boolean }) =>
      execute(o.json, () =>
        runMerge(cwd(), task, o, (line) => {
          if (!o.json) process.stderr.write(`${line}\n`);
        }),
      ),
    );

  for (const [name, method, description] of [
    ["replay", "run.replay", "Show what an agent did on a task's latest run, or at a step"],
    ["why", "run.why", "Show what an agent was given, why that model, and how it ended"],
  ] as const) {
    program
      .command(`${name} <task> [step]`)
      .description(description)
      .option("--json", jsonFlag)
      .action((task: string, step: string | undefined, o: { json?: boolean }) =>
        execute(o.json, () => runTranscript(cwd(), method, task, step)),
      );
  }

  program
    .command("intake")
    .description("Queue open GitHub issues that carry the intake label")
    .option("--label <name>", "the label to look for")
    .option("--track <track>", "feature, bugfix, hotfix or quick")
    .option("--dry-run", "list them without queueing")
    .option("--json", jsonFlag)
    .action((o: IntakeOptions & { json?: boolean }) => execute(o.json, () => runIntake(cwd(), o)));

  program
    .command("notify [action]")
    .description("Approvals on your phone through ntfy: setup, test or off")
    .option("--server <url>", "an ntfy server of your own")
    .option("--token <token>", "an ntfy access token")
    .option("--detail", "send plan and summary text too")
    .option("--no-detail", "send task titles only")
    .option("--no-buttons", "notify only; answer at the terminal")
    .option("--buttons", "answer from the notification")
    .option("--json", jsonFlag)
    .action((action: string | undefined, o: NotifyOptions & { json?: boolean }) =>
      execute(o.json, () => runNotify(cwd(), action, o)),
    );

  program
    .command("golden [action] [name]")
    .description("Saved tasks that measure your agents and skills: list, add or run")
    .option("--task <text>", "what to do (add)")
    .option("--track <track>", "feature, bugfix, hotfix or quick (add)")
    .option("--expect <command...>", "commands that must pass afterwards (add)")
    .option("--json", jsonFlag)
    .action(
      (
        action: string | undefined,
        name: string | undefined,
        o: GoldenOptions & { json?: boolean },
      ) => execute(o.json, () => runGolden(cwd(), action, name, o)),
    );

  program
    .command("health")
    .description("Which skills show up in work that had to be redone")
    .option("--json", jsonFlag)
    .action((o: { json?: boolean }) => execute(o.json, () => runHealth(cwd())));

  program
    .command("journal [action] [id]")
    .description("Shared notes: list, verify <id>, remove <id>, or export to LEARNINGS.md")
    .option("--json", jsonFlag)
    .action((action: string | undefined, id: string | undefined, o: { json?: boolean }) =>
      execute(o.json, () => runJournal(cwd(), action, id)),
    );

  program
    .command("__journal-mcp", { hidden: true })
    .requiredOption("--repo <path>")
    .action(async (o: { repo: string }) => {
      await serveJournalMcp(process.stdin, process.stdout, async (query, files) => {
        const client = await RpcClient.connect(socketPath(o.repo));
        try {
          return (await client.call<{ text: string }>("journal.search", { query, files })).text;
        } finally {
          client.close();
        }
      });
    });

  program
    .command("__daemon", { hidden: true })
    .requiredOption("--repo <path>")
    .option("--max-cpu <percent>")
    .option("--max-ram <size>")
    .option("--max-agents <n>")
    .option("--pace <mode>")
    .action(async (o: UpOptions & { repo: string }) => {
      const { repo, ...flags } = o;
      await runDaemonProcess(repo, flags);
    });

  return program;
}
