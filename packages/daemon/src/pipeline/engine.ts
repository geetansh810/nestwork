import { mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { ClaudeRunner, type RunHandle, type RunOptions } from "@nestwork/adapter-claude";
import type { Approval, ApprovalKind, Mode, Step, Task, Config } from "@nestwork/core";
import { allowedModel } from "@nestwork/core";
import type { DaemonContext } from "../context.js";
import { logsDir } from "../paths.js";
import type { Executor } from "../scheduler/executor.js";
import { newRunId, recordRun } from "../scheduler/run-recorder.js";
import { recordFixedGates, journalRepo } from "../journal/capture.js";
import { addEntry, refreshStale } from "../journal/journal.js";
import { JOURNAL_TOOL, writeMcpConfig } from "../journal/mcp.js";
import { splitNotes } from "../journal/notes.js";
import { formatEntries, rankEntries } from "../journal/rank.js";
import { planFiles } from "../context/repo-map.js";
import { assessTask, describeSafety, describeSecrets } from "../safety/assess.js";
import { ALLOW_COMMENT } from "../safety/secrets.js";
import { applyProfile } from "../permissions.js";
import { saveRunInput } from "../replay.js";
import { leanActive } from "../plugin-overlap.js";
import { describeGates, runGates, unknownChecks } from "./gates.js";
import { execFile } from "node:child_process";
import { loadGolden } from "../golden/files.js";
import { finishGolden } from "../golden/results.js";
import { gateBeforeBuild, missingSteps, withPersonGates } from "../organisation/pipeline-policy.js";
import { hasNoUi } from "./ui-check.js";
import { chooseCli, diffForGemini, otherModel, startOtherCli } from "./other-cli.js";
import { agentsJsonFor, ensureLibraryPlugin, resolveAgent } from "../library-lookup.js";
import { nightTools, expandGates, GATES_RULE } from "./night-limits.js";
import { isNoChange, joinMap, readMap, splitMap, writeMap } from "./project-map.js";
import { buildContextPrefix } from "../context/context.js";
import { learnTable, route } from "../routing.js";
import {
  countShortcuts,
  describeReuse,
  duplicatesFrom,
  findAddedDefinitions,
} from "./reuse-check.js";
import { VERDICT_SCHEMA, VERDICT_TOOL, formatReview, readVerdict } from "./verdict.js";
import { loadPipeline, readPrompt } from "./load.js";
import { buildPrompt, buildSystemAddition } from "./prompt.js";
import type { Pipeline, StepDef } from "./schema.js";
import { writesCode } from "./schema.js";
import { taskDir, writeState } from "./state-file.js";

/** How often a failing step may run again before the task escalates to a person. */
export const MAX_STEP_ATTEMPTS = 3;
const SUMMARY_CHARS = 700;
export const BUDGET_PREFIX = "Token budget";

type Gate = { when: "before" | "after"; kind: ApprovalKind };

type Decision =
  | { kind: "finished" }
  | { kind: "wait" }
  | { kind: "ask"; def: StepDef; gate: Gate }
  | { kind: "run"; def: StepDef; feedback: string | undefined }
  | { kind: "reopen"; from: number; feedback: string | undefined }
  | { kind: "fail"; reason: string };

type StepOutcome = "continue" | "stop";

interface Alloc {
  port: number;
  env: Record<string, string>;
}

/** Anything wrapped around a command (a pipe, `; echo`) is refused, so say so up front. */
const commandsNote = (gates: Config["gates"]) =>
  `You may run these commands, each on its own, with no pipes or extra commands:\n${Object.values(
    gates,
  )
    .filter(Boolean)
    .map((c) => `- \`${c}\``)
    .join("\n")}`;

/**
 * Runs a task through its pipeline, one step at a time. Progress lives in the
 * event store (and mirrored in STATE.md), so a step's position is always read
 * back from there: the engine can stop anywhere, for an approval, a pause or a
 * crash, and the next `execute` carries on.
 */
export class PipelineExecutor implements Executor {
  private readonly active = new Map<number, RunHandle>();
  private stopping = false;
  /** The built-in skills folder, written once per repo while the daemon runs. */
  private readonly plugins = new Map<string, string>();

  async execute(task: Task, ctx: DaemonContext): Promise<void> {
    const { store, git, ports, repoRoot } = ctx;
    const gated = withPersonGates(loadPipeline(repoRoot, task.pipeline), ctx.policy());
    const sourced = task.source ? gateBeforeBuild(gated) : gated;
    // A golden run measures the pipeline and leaves no trace outside this machine.
    const pipeline = task.golden
      ? { ...sourced, steps: sourced.steps.filter((s) => s.kind !== "push") }
      : sourced;
    // The policy can change while a task waits in the queue.
    const refused = missingSteps(pipeline, ctx.policy());
    if (refused) {
      store.append({ type: "task.failed", taskId: task.id, data: { reason: refused } });
      return;
    }
    const dir = taskDir(repoRoot, task);
    mkdirSync(dir, { recursive: true });

    const allocation = await ports.allocate(task.slug);
    const alloc: Alloc = { port: allocation.port, env: allocation.env };
    try {
      let worktree = git.getWorktree(task.slug);
      if (!worktree) {
        if (ctx.config().git.fetchBeforeTask) await git.fetchBase();
        const from = task.golden ? loadGolden(repoRoot, task.golden).base : undefined;
        worktree = await git.createWorktree({
          slug: task.slug,
          track: task.track,
          ...(from && { from }),
        });
      }
      store.append({
        type: "task.started",
        taskId: task.id,
        data: {
          worktree: worktree.path,
          branch: worktree.branch,
          base: `${worktree.baseRef} @ ${worktree.baseSha.slice(0, 7)}`,
        },
      });

      for (;;) {
        if (this.interrupted(task, ctx)) return;
        const decision = this.decide(task, pipeline, ctx);
        if (decision.kind === "finished") {
          store.append({ type: "task.done", taskId: task.id });
          await this.writeState(task, pipeline, ctx, [], "finished");
          return;
        }
        if (decision.kind === "wait") return;
        if (decision.kind === "fail") {
          store.append({ type: "task.failed", taskId: task.id, data: { reason: decision.reason } });
          await this.writeState(task, pipeline, ctx, [decision.reason], "stopped");
          return;
        }
        if (decision.kind === "ask") {
          await this.askApproval(task, pipeline, decision.def, decision.gate, ctx, dir);
          return;
        }
        if (decision.kind === "reopen") {
          this.reopen(task, pipeline, decision.from, decision.feedback, ctx, dir);
          continue;
        }
        const outcome = await this.runStep(
          task,
          pipeline,
          decision.def,
          decision.feedback,
          ctx,
          alloc,
        );
        if (outcome === "stop") return;
      }
    } finally {
      this.active.delete(task.id);
      ports.release(task.slug);
      await finishGolden(task, ctx);
    }
  }

  async pause(taskId: number): Promise<void> {
    await this.active.get(taskId)?.pause();
  }

  async stopAll(): Promise<void> {
    this.stopping = true;
    await Promise.all([...this.active.values()].map((handle) => handle.pause()));
  }

  private interrupted(task: Task, ctx: DaemonContext): boolean {
    if (this.stopping) {
      ctx.store.append({
        type: "task.state",
        taskId: task.id,
        data: { state: "queued", reason: "daemon stopping" },
      });
      return true;
    }
    return ctx.store.task(task.id)?.state === "paused";
  }

  // ---- deciding what happens next ------------------------------------------------------

  private gateFor(def: StepDef, mode: Mode): Gate | undefined {
    if (def.gate === "person") {
      return {
        when: def.kind === "push" ? "before" : "after",
        kind: def.approval ?? (def.kind === "push" ? "push" : "plan"),
      };
    }
    // Step mode: a person confirms after every step that has no gate of its own.
    return mode === "step" ? { when: "after", kind: "approach" } : undefined;
  }

  private decide(task: Task, pipeline: Pipeline, ctx: DaemonContext): Decision {
    const { store } = ctx;
    const mode = this.modeOf(task, ctx);
    const steps = new Map(store.steps(task.id).map((s) => [s.n, s]));
    const approvals = store.approvals({ taskId: task.id });
    const doneAt = this.doneTimes(task, ctx);

    const escalation = this.unhandledEscalation(task, pipeline, approvals, ctx);
    if (escalation) return escalation;

    for (const [index, def] of pipeline.steps.entries()) {
      const step = steps.get(def.n);
      const finished = step?.status === "done";
      const gate =
        task.golden || this.skipped(task, def, ctx) ? undefined : this.gateFor(def, mode);

      if (gate?.when === "before" && !finished) {
        const previous = pipeline.steps[index - 1];
        const approval = this.currentApproval(
          approvals,
          def.n,
          previous ? (doneAt.get(previous.n) ?? 0) : 0,
        );
        if (!approval) return { kind: "ask", def, gate };
        if (!approval.decision) return { kind: "wait" };
        if (approval.decision === "rejected") {
          return {
            kind: "reopen",
            from: def.onReject ?? previous?.n ?? def.n,
            feedback: approval.feedback,
          };
        }
      }

      if (!finished) return { kind: "run", def, feedback: this.readFeedback(task, def.n, ctx) };

      if (gate?.when === "after") {
        const approval = this.currentApproval(approvals, def.n, doneAt.get(def.n) ?? 0);
        if (!approval) return { kind: "ask", def, gate };
        if (!approval.decision) return { kind: "wait" };
        if (approval.decision === "rejected")
          return { kind: "reopen", from: def.onReject ?? def.n, feedback: approval.feedback };
      }
    }
    return { kind: "finished" };
  }

  /** A UI-only step on work with no UI. An organisation that names the step still gets it. */
  private skipped(task: Task, def: StepDef, ctx: DaemonContext): boolean {
    if (def.onlyIf !== "ui") return false;
    const policy = ctx.policy();
    const named = [...(policy?.requiredSteps ?? []), ...(policy?.personSteps ?? [])];
    if (named.some((n) => n.trim().toLowerCase() === def.name.toLowerCase())) return false;
    return hasNoUi(taskDir(ctx.repoRoot, task));
  }

  /**
   * After the work, ask whether the project map is still true. A changed map is written into
   * the worktree so it is committed with the task. Returns the step's text with a note on it.
   */
  private async updateMap(
    task: Task,
    def: StepDef,
    text: string,
    worktree: string,
    ctx: DaemonContext,
    alloc: Alloc,
    dir: string,
  ): Promise<string> {
    const current = readMap(worktree);
    if (!current) return text;
    writeFileSync(join(dir, "MAP-CURRENT.md"), joinMap(current));
    const step: StepDef = {
      ...def,
      name: "update the project map",
      promptFile: "step-map-update.md",
      reads: ["MAP-CURRENT.md", ...def.reads],
      allowedTools: ["Read", "Glob", "Grep"],
      projectMap: undefined,
      review: undefined,
    };
    const outcome = await this.runAgent(task, step, undefined, ctx, alloc, dir);
    if (outcome.stop || isNoChange(outcome.text))
      return `${text}\n\nProject map: still true, not changed.`;
    writeMap(worktree, splitMap(outcome.text).map);
    return `${text}\n\nProject map: updated (.nestwork/ARCHITECTURE.md and CONVENTIONS.md).`;
  }

  /**
   * A sentence when the task has used more than its token allowance, else undefined. Each time a
   * person approves going on, the allowance grows by one budget. Tokens are input plus output,
   * counting what was written to the prompt cache but not what was read back from it.
   */
  private overBudget(task: Task, ctx: DaemonContext): string | undefined {
    const budget = ctx.config().pacing.tokenBudgetPerTask;
    const used = ctx.store.runs(task.id).reduce((n, r) => n + r.tokensIn + r.tokensOut, 0);
    const extensions = ctx.store
      .approvals({ taskId: task.id })
      .filter(
        (a) =>
          a.kind === "escalation" &&
          a.decision === "approved" &&
          a.summary.startsWith(BUDGET_PREFIX),
      ).length;
    const allowed = budget * (1 + extensions);
    if (used <= allowed) return undefined;
    return `${BUDGET_PREFIX}: ${task.slug} has used ${used.toLocaleString("en-US")} of its ${allowed.toLocaleString("en-US")} tokens. Approve to give it ${budget.toLocaleString("en-US")} more, or reject to stop it.`;
  }

  /** New functions the build added that already exist elsewhere, and shortcuts it marked for later. */
  private async reuseCheck(task: Task, ctx: DaemonContext): Promise<string> {
    const { diff, untracked } = await ctx.git.diffAgainstBase(task.slug);
    const asDiff = untracked
      .map(
        (f) =>
          `diff --git a/${f.path} b/${f.path}\n${f.text
            .split("\n")
            .map((l) => `+${l}`)
            .join("\n")}`,
      )
      .join("\n");
    const all = `${diff}\n${asDiff}`;
    const worktree = join(ctx.repoRoot, ctx.store.task(task.id)?.worktree ?? "");
    const duplicates = [];
    for (const definition of findAddedDefinitions(all).slice(0, MAX_REUSE_LOOKUPS)) {
      const hits = await grepDefinition(worktree, definition.name);
      duplicates.push(...duplicatesFrom(definition, hits));
    }
    const shortcuts = countShortcuts(all);
    ctx.store.append({
      type: "lean.checked",
      taskId: task.id,
      data: { duplicates: duplicates.length, shortcuts },
    });
    return describeReuse(duplicates, shortcuts);
  }

  /** A task's own mode (`owl step`) wins over the daemon's. */
  private modeOf(task: Task, ctx: DaemonContext): Mode {
    const own = ctx.store.events({ taskId: task.id, types: ["task.mode"] }).at(-1);
    return (own?.data["mode"] as Mode | undefined) ?? ctx.mode();
  }

  /** When each step last finished, so an approval from before a re-run is not mistaken for a new one. */
  private doneTimes(task: Task, ctx: DaemonContext): Map<number, number> {
    const out = new Map<number, number>();
    for (const event of ctx.store.events({ taskId: task.id, types: ["step.done"] })) {
      out.set(event.data["n"] as number, event.at);
    }
    return out;
  }

  private currentApproval(
    approvals: Approval[],
    n: number,
    notBefore: number,
  ): Approval | undefined {
    return approvals
      .filter((a) => a.step === n && a.kind !== "escalation" && a.requestedAt >= notBefore)
      .at(-1);
  }

  /** An escalation a person has answered: reopen the failing work, with their note, once. */
  private unhandledEscalation(
    task: Task,
    pipeline: Pipeline,
    approvals: Approval[],
    ctx: DaemonContext,
  ): Decision | undefined {
    const answered = approvals
      .filter((a) => a.kind === "escalation" && a.decidedAt !== undefined)
      .at(-1);
    if (!answered || answered.decidedAt === undefined) return undefined;
    if (approvals.some((a) => a.kind === "escalation" && !a.decision)) return { kind: "wait" };
    const resets = ctx.store.events({ taskId: task.id, types: ["step.reset"] });
    if (resets.some((e) => e.at >= (answered.decidedAt ?? 0))) return undefined;
    if (answered.decision === "rejected" && answered.summary.startsWith(BUDGET_PREFIX)) {
      return { kind: "fail", reason: "stopped at the token budget" };
    }
    const def = pipeline.steps.find((s) => s.n === answered.step);
    // A budget answer just lets the same step go ahead; other escalations go back to where the trouble started.
    const budget = answered.summary.startsWith(BUDGET_PREFIX);
    return {
      kind: "reopen",
      from: budget ? answered.step : (def?.retryStep ?? def?.review?.changesTo ?? answered.step),
      feedback: answered.feedback,
    };
  }

  private reopen(
    task: Task,
    pipeline: Pipeline,
    from: number,
    feedback: string | undefined,
    ctx: DaemonContext,
    dir: string,
  ): void {
    for (const def of pipeline.steps.filter((s) => s.n >= from)) {
      ctx.store.append({ type: "step.reset", taskId: task.id, data: { n: def.n } });
    }
    if (feedback) writeFileSync(join(dir, `FEEDBACK-${from}.md`), feedback);
  }

  private readFeedback(task: Task, n: number, ctx: DaemonContext): string | undefined {
    const file = join(taskDir(ctx.repoRoot, task), `FEEDBACK-${n}.md`);
    return existsSync(file) ? readFileSync(file, "utf8") : undefined;
  }

  // ---- approvals -----------------------------------------------------------------------

  private async askApproval(
    task: Task,
    pipeline: Pipeline,
    def: StepDef,
    gate: Gate,
    ctx: DaemonContext,
    dir: string,
  ): Promise<void> {
    const source =
      def.writes && gate.when === "after"
        ? join(dir, def.writes)
        : def.reads[0]
          ? join(dir, def.reads[0])
          : undefined;
    let text =
      source && existsSync(source) ? readFileSync(source, "utf8") : `Step ${def.n} ${def.name}`;
    // A push is judged by what is in it, so the person sees that first.
    if (def.kind === "push") text = `${describeSafety(await assessTask(ctx, task))}\n\n${text}`;
    // Whoever approves should know a stranger may have written what the agents are acting on.
    if (task.source) {
      const { number, author, url } = task.source;
      text = `From GitHub issue #${number} by ${author}: ${url}\n\n${text}`;
    }
    // STATE.md first: the moment the approval exists, a person (or a test) may read it.
    await this.writeState(task, pipeline, ctx, [], `waiting for approval of ${def.n} ${def.name}`);
    this.requestApproval(task, def.n, gate.kind, text, ctx);
  }

  private requestApproval(
    task: Task,
    step: number,
    kind: ApprovalKind,
    summary: string,
    ctx: DaemonContext,
  ): void {
    const id = Math.max(0, ...ctx.store.approvals().map((a) => a.id)) + 1;
    ctx.store.append({
      type: "approval.requested",
      taskId: task.id,
      data: {
        approval: { id, step, kind, summary: summary.trim().slice(0, SUMMARY_CHARS) },
        // In night mode nobody is watching: it waits on the morning list.
        ...(this.modeOf(task, ctx) === "night" && { morning: true }),
      },
    });
  }

  // ---- running a step ------------------------------------------------------------------

  private async runStep(
    task: Task,
    pipeline: Pipeline,
    def: StepDef,
    feedback: string | undefined,
    ctx: DaemonContext,
    alloc: Alloc,
  ): Promise<StepOutcome> {
    const { store, git, repoRoot } = ctx;
    const dir = taskDir(repoRoot, task);
    if (def.kind === "agent") {
      const over = this.overBudget(task, ctx);
      if (over) return this.escalate(task, pipeline, def, over, ctx);
    }
    const attempts = this.attemptsSince(task, def.n, ctx);
    const stepRecord = {
      n: def.n,
      name: def.name,
      role: def.role ?? def.kind,
      model: def.model ?? "none",
      attempts,
    };
    store.append({ type: "step.started", taskId: task.id, data: { step: stepRecord } });
    await this.writeState(task, pipeline, ctx, [], `${def.n} ${def.name} (running)`);

    let text: string;
    switch (def.kind) {
      case "agent": {
        const worktree = join(repoRoot, store.task(task.id)?.worktree ?? "");
        if (this.skipped(task, def, ctx)) {
          text =
            "The requirements say nothing a person sees changes, so there is nothing to design.";
          break;
        }
        const known = def.projectMap === "create" ? readMap(worktree) : undefined;
        if (known) {
          // The repo already has a map: use it and save the run.
          text = `Using the project map in .nestwork/.\n\n${joinMap(known)}`;
          break;
        }
        const outcome = await this.runAgent(task, def, feedback, ctx, alloc, dir);
        if (outcome.stop) return "stop";
        text = outcome.text;
        const { lean } = ctx.config();
        if (lean.reuseCheck && leanActive(repoRoot, lean.enabled) && writesCode(def))
          text = `${text}\n\n${await this.reuseCheck(task, ctx)}`;
        if (def.projectMap === "create") writeMap(worktree, splitMap(text).map);
        if (def.projectMap === "update")
          text = await this.updateMap(task, def, text, worktree, ctx, alloc, dir);
        if (def.review) {
          const looped = await this.afterReview(task, pipeline, def, outcome, ctx, dir);
          if (looped.text === undefined) return looped.outcome;
          text = looped.text;
        }
        break;
      }
      case "base": {
        const result = await git.refreshBase(task.slug);
        if (result.conflict) {
          return this.escalate(
            task,
            pipeline,
            def,
            "The latest base conflicts with this task's branch. Resolve it in the worktree, then approve to continue.",
            ctx,
          );
        }
        text = `Base is ${result.baseSha.slice(0, 7)}${result.moved ? " (moved forward)" : ""}${result.stale ? " (offline, using the local copy)" : ""}.`;
        break;
      }
      case "gates": {
        if (!ctx.config().modules.qualityGates) {
          text = "Quality gates are turned off, so no checks ran.";
          this.writeArtifact(dir, def, text);
          break;
        }
        const worktree = join(repoRoot, store.task(task.id)?.worktree ?? "");
        const { gates } = ctx.config();
        const unknown = unknownChecks(gates, def.checks);
        if (unknown.length > 0) {
          return this.escalate(
            task,
            pipeline,
            def,
            `The pipeline asks for checks with no command: ${unknown.join(", ")}. Add them under gates in .nestwork/config.yaml, then approve to try again.`,
            ctx,
          );
        }
        const results = await runGates(gates, worktree, alloc.env, def.checks);
        for (const r of results) {
          store.append({
            type: r.passed ? "gate.passed" : "gate.failed",
            taskId: task.id,
            data: {
              gate: r.gate,
              command: r.command,
              exitCode: r.exitCode,
              output: r.passed ? "" : r.output,
              step: def.n,
            },
          });
        }
        text = describeGates(results);
        this.writeArtifact(dir, def, text);
        if (results.some((r) => !r.passed))
          return this.gatesFailed(task, pipeline, def, text, ctx, dir);
        if (results.length > 0 && ctx.config().journal.enabled && !task.golden) {
          const changed = await git.diffAgainstBase(task.slug);
          await recordFixedGates(ctx, task, worktree, changedFiles(changed));
        }
        break;
      }
      case "push": {
        const config = ctx.config();
        const report = await assessTask(ctx, task);
        if (report.secrets.length) {
          return this.escalate(
            task,
            pipeline,
            def,
            `Not pushed. ${describeSecrets(report)}\n\nRemove them in the worktree, or add a "${ALLOW_COMMENT}" comment to a line that is not one, then approve to scan again.`,
            ctx,
          );
        }
        try {
          const sha = config.git.agentCommits
            ? await git.commitAll(task.slug, task.title.split("\n")[0] ?? task.slug)
            : undefined;
          const pushed = await git.push(task.slug);
          text = `${sha ? `Committed ${sha.slice(0, 7)}. ` : ""}Pushed ${pushed.branch} to ${pushed.remote}.`;
          if (config.journal.enabled) {
            await addEntry(journalRepo(ctx), {
              kind: "output",
              text: `Pushed ${pushed.branch}: ${task.title.split("\n")[0] ?? task.slug}`,
              agent: "git",
              taskId: task.id,
            });
          }
        } catch (error) {
          // No remote, no permission, a rejected push: the person can fix it and say to try again.
          const reason = error instanceof Error ? error.message.split("\n")[0] : String(error);
          return this.escalate(
            task,
            pipeline,
            def,
            `The push failed: ${reason}\n\nFix it (for example add an origin remote), then approve to try again.`,
            ctx,
          );
        }
        break;
      }
    }

    this.writeArtifact(dir, def, text);
    const feedbackFile = join(dir, `FEEDBACK-${def.n}.md`);
    if (existsSync(feedbackFile)) rmSync(feedbackFile);
    store.append({
      type: "step.done",
      taskId: task.id,
      data: { n: def.n, ...(def.writes && { artifact: join(dir, def.writes) }) },
    });
    // A failed checkpoint costs only the ability to undo this step, so it must not stop the task.
    await git
      .checkpoint(task.slug, def.n)
      .catch((error: unknown) => ctx.log(`${task.slug}: checkpoint failed: ${String(error)}`));
    await this.writeState(task, pipeline, ctx, [], "next step");
    return "continue";
  }

  private async runAgent(
    task: Task,
    def: StepDef,
    feedback: string | undefined,
    ctx: DaemonContext,
    alloc: Alloc,
    dir: string,
  ): Promise<{ stop: true } | { stop: false; text: string; structured?: unknown }> {
    const { store, repoRoot } = ctx;
    const config = ctx.config();
    const worktree = join(repoRoot, store.task(task.id)?.worktree ?? "");
    const runId = newRunId();
    const role = def.role ?? "agent";
    // Only claude sessions are resumed: the others start the step again.
    const resumeSessionId = def.cli ? undefined : this.resumable(task, def.n, ctx);
    // Unattended runs get the strict list; the step's own tools only apply while someone is around.
    // An issue was written by someone else, so it gets the limits of a run nobody is watching.
    const restricted =
      this.modeOf(task, ctx) === "night" || task.night || Boolean(task.source || task.golden);
    // `Skill` lets the agent load the skills its instructions name.
    const stepTools = [...expandGates(def.allowedTools, config.gates), "Skill"];
    const unprofiled = restricted
      ? nightTools(stepTools, config.gates, config.safety.protected)
      : { allowed: stepTools, disallowed: [] as string[] };
    const rules = applyProfile(
      config.permissions.roles[role] ?? "full",
      unprofiled,
      config.permissions.testPaths,
    );
    const other = chooseCli(def, {
      restricted,
      profile: config.permissions.roles[role] ?? "full",
      config,
    });
    // Repo first, then the user's own, then the built-in library.
    const found = resolveAgent(role, { repoRoot });
    const { library } = config.modules;
    const agent = library || found?.source !== "built-in" ? found : undefined;
    // The cheapest model likely to do this step; failures move it up a tier.
    const routed = route({
      // A step written for another CLI names that CLI's model, which means nothing to claude.
      stepModel:
        (def.cli && def.cli !== "claude" ? undefined : def.model) ?? agent?.def.model ?? "sonnet",
      role,
      title: task.title,
      plannedFiles: task.files.length,
      priorFailures: Math.max(0, this.attemptsSince(task, def.n, ctx) - 1),
      agent: agent?.def,
      taskModel: task.model,
      config: config.routing,
      learned: learnTable(store),
    });
    const claudeModel = allowedModel(routed.model, config.routing.allowed);
    const model = other.cli ? (otherModel(other.cli, def, config) ?? other.cli) : claudeModel;
    const routedBecause = other.cli
      ? `${other.cli}, as the step asks`
      : [
          claudeModel === routed.model
            ? routed.reason
            : `${claudeModel}: the only models allowed here`,
          other.refused,
        ]
          .filter(Boolean)
          .join("; ");
    const pluginKey = `${repoRoot}:${library}`;
    let plugin = this.plugins.get(pluginKey);
    if (!plugin) {
      plugin = ensureLibraryPlugin({ repoRoot }, { builtins: library });
      this.plugins.clear();
      this.plugins.set(pluginKey, plugin);
    }

    const prefix = await buildContextPrefix({
      ctx,
      task,
      worktree,
      step: def.n,
      readsPlan: def.reads.includes("PLAN.md"),
      taskDir: dir,
    });
    const journal =
      // Only claude gets the journal's search tool and writes notes to it.
      config.journal.enabled && !task.golden && !other.cli
        ? await this.journalForRun(task, def, dir, ctx)
        : undefined;
    const prompt = buildPrompt(task, def, dir, feedback, `${prefix}${journal?.notes ?? ""}`);
    const system = [
      // A review answers in a fixed shape, which leaves no room for a notes block.
      journal && !def.review ? readPrompt(repoRoot, "journal.md") : undefined,
      buildSystemAddition(readPrompt(repoRoot, def.promptFile ?? ""), def),
      def.allowedTools.includes(GATES_RULE) ? commandsNote(config.gates) : undefined,
      leanActive(repoRoot, config.lean.enabled) && writesCode(def)
        ? readPrompt(repoRoot, "lean.md")
        : undefined,
    ]
      .filter(Boolean)
      .join("\n\n");
    saveRunInput(repoRoot, runId, {
      prompt,
      system,
      allowed: rules.allowed,
      disallowed: rules.disallowed,
    });
    const onUnknown = (reason: string) => ctx.log(`${task.slug}: skipped ${reason}`);
    const claude = new ClaudeRunner({
      binary: config.claude.binary,
      extraArgs: config.claude.extraArgs,
      onUnknown,
    });
    const claudeOptions = (): RunOptions => ({
      cwd: worktree,
      prompt,
      appendPrompt: system,
      model,
      ...(agent && {
        agent: agent.name,
        agentsJson: agentsJsonFor(agent, model, [
          ...(journal ? [JOURNAL_TOOL] : []),
          ...(def.review ? [VERDICT_TOOL] : []),
        ]),
      }),
      ...(journal && { mcpConfig: journal.mcpConfig }),
      pluginDirs: [plugin],
      allowedTools: journal ? [...rules.allowed, JOURNAL_TOOL] : rules.allowed,
      ...(rules.disallowed.length && { disallowedTools: rules.disallowed }),
      permissionMode: "dontAsk",
      permissionPrompts: "none",
      settingSources: "project",
      env: alloc.env,
      logDir: logsDir(repoRoot),
      runId,
      ...(def.review && { jsonSchema: VERDICT_SCHEMA as unknown as Record<string, unknown> }),
      ...(resumeSessionId && !feedback && { resumeSessionId }),
    });
    const handle = other.cli
      ? startOtherCli({
          cli: other.cli,
          def,
          config,
          cwd: worktree,
          parts: [
            agent?.def.prompt,
            system,
            prompt,
            await diffForGemini(other.cli, def, ctx.git, task.slug),
          ],
          readOnly: !writesCode(def),
          env: alloc.env,
          logDir: logsDir(repoRoot),
          runId,
          onUnknown,
        })
      : claude.start(claudeOptions());
    this.active.set(task.id, handle);
    const outcome = await recordRun(
      store,
      {
        taskId: task.id,
        step: def.n,
        agent: `${role}-${task.id}`,
        role,
        model,
        source: agent?.source ?? "built-in",
        ...(agent?.hash && { agentFileHash: agent.hash }),
        routedBecause,
        port: alloc.port,
      },
      handle,
      runId,
    );
    this.active.delete(task.id);

    if (this.stopping || store.task(task.id)?.state === "paused") return { stop: true };
    const result = outcome.result;
    if (result?.["usageLimit"] === true) {
      store.append({
        type: "task.state",
        taskId: task.id,
        data: { state: "queued", reason: "usage limit" },
      });
      return { stop: true };
    }
    if (outcome.exit.crashed || !result || result["isError"] === true) {
      const reason = outcome.exit.crashed
        ? other.cli
          ? `${other.cli} ended without a result (exit ${outcome.exit.exit ?? "signal"}); check it is installed and signed in`
          : `process ended without a result (exit ${outcome.exit.exit ?? "signal"})`
        : String(result?.["terminalReason"] ?? "run reported an error");
      store.append({ type: "step.blocked", taskId: task.id, data: { n: def.n, reason } });
      store.append({ type: "task.failed", taskId: task.id, data: { reason, step: def.n } });
      return { stop: true };
    }
    const answer = String(result["resultText"] ?? result["result"] ?? "");
    const { text, notes } = splitNotes(answer);
    if (journal) {
      for (const note of notes) {
        await addEntry(
          journalRepo(ctx),
          { ...note, agent: `${role}-${task.id}`, taskId: task.id },
          worktree,
        );
      }
    }
    // Without a structured answer the whole review is the feedback, not just its last lines.
    const spoken = other.cli && def.review ? readVerdict(undefined, text) : undefined;
    return {
      stop: false,
      text,
      structured: spoken ? { ...spoken, summary: text } : result["structuredOutput"],
    };
  }

  /** The notes worth putting in this step's prompt, and what lets the agent search for more. */
  private async journalForRun(
    task: Task,
    def: StepDef,
    dir: string,
    ctx: DaemonContext,
  ): Promise<{ notes: string; mcpConfig: string }> {
    const repo = journalRepo(ctx);
    await refreshStale(repo);
    const plan = join(dir, "PLAN.md");
    const planned =
      def.reads.includes("PLAN.md") && existsSync(plan)
        ? planFiles(readFileSync(plan, "utf8"))
        : [];
    const found = rankEntries(
      ctx.store.journal(),
      { text: task.title, files: [...task.files, ...planned] },
      ctx.config().journal.maxInPrompt,
    );
    if (found.length > 0) {
      ctx.store.append({
        type: "journal.used",
        taskId: task.id,
        data: { ids: found.map((entry) => entry.id), step: def.n },
      });
    }
    return {
      notes: found.length ? `## Notes from earlier runs\n\n${formatEntries(found)}\n\n` : "",
      mcpConfig: writeMcpConfig(ctx.repoRoot),
    };
  }

  /**
   * What to do with a review's verdict: approve and go on, send the work back with the issues
   * (at most `max` times, then ask the person), or go back to the requirements.
   * Returns the artifact text to carry on, or the outcome to return from the step.
   */
  private async afterReview(
    task: Task,
    pipeline: Pipeline,
    def: StepDef,
    outcome: { text: string; structured?: unknown },
    ctx: DaemonContext,
    dir: string,
  ): Promise<{ text: string; outcome?: undefined } | { text?: undefined; outcome: StepOutcome }> {
    const review = def.review;
    if (!review) return { text: outcome.text };
    const result = readVerdict(outcome.structured, outcome.text);
    if (!result) {
      const outcomeAfter = await this.escalate(
        task,
        pipeline,
        def,
        `The reviewer gave no verdict.\n\n${outcome.text.slice(-500)}`,
        ctx,
      );
      return { outcome: outcomeAfter };
    }
    const text = formatReview(result);
    ctx.store.append({
      type: "step.verdict",
      taskId: task.id,
      data: { n: def.n, verdict: result.verdict, issues: result.issues.length },
    });
    if (result.verdict === "APPROVE") return { text };

    this.writeArtifact(dir, def, text);
    if (result.verdict === "CHANGES_NEEDED" && this.attemptsSince(task, def.n, ctx) >= review.max) {
      const stopped = await this.escalate(
        task,
        pipeline,
        def,
        `The review still wants changes after ${review.max} tries.\n\n${text}`,
        ctx,
      );
      return { outcome: stopped };
    }
    const target =
      result.verdict === "WRONG_REQUIREMENT"
        ? ((pipeline.steps.find((s) => s.n >= (review.wrongTo ?? 0)) ?? pipeline.steps[0])?.n ??
          review.changesTo)
        : review.changesTo;
    this.reopen(task, pipeline, target, text, ctx, dir);
    return { outcome: "continue" };
  }

  /** A run for this step that was cut off before it finished, so its session can be continued. */
  private resumable(task: Task, n: number, ctx: DaemonContext): string | undefined {
    const run = ctx.store
      .runs(task.id)
      .filter((r) => r.step === n)
      .at(-1);
    if (!run?.sessionId) return undefined;
    const finished = ctx.store
      .events({ taskId: task.id, types: ["run.result"] })
      .some((e) => e.runId === run.id);
    return finished ? undefined : run.sessionId;
  }

  private async gatesFailed(
    task: Task,
    pipeline: Pipeline,
    def: StepDef,
    report: string,
    ctx: DaemonContext,
    dir: string,
  ): Promise<StepOutcome> {
    const target = def.retryStep;
    if (target !== undefined && this.attemptsSince(task, target, ctx) < MAX_STEP_ATTEMPTS) {
      this.reopen(task, pipeline, target, report, ctx, dir);
      return "continue";
    }
    ctx.store.append({
      type: "step.blocked",
      taskId: task.id,
      data: { n: def.n, reason: "checks failing" },
    });
    return this.escalate(
      task,
      pipeline,
      def,
      `Checks are still failing after ${MAX_STEP_ATTEMPTS} tries.\n\n${report}`,
      ctx,
    );
  }

  private async escalate(
    task: Task,
    pipeline: Pipeline,
    def: StepDef,
    summary: string,
    ctx: DaemonContext,
  ): Promise<StepOutcome> {
    ctx.store.append({ type: "step.blocked", taskId: task.id, data: { n: def.n } });
    if (task.golden) {
      // Nobody is waiting on a golden run, so getting stuck is its result.
      const reason = summary.split("\n")[0] ?? "blocked";
      ctx.store.append({ type: "task.failed", taskId: task.id, data: { reason, step: def.n } });
      return "stop";
    }
    await this.writeState(
      task,
      pipeline,
      ctx,
      [summary.split("\n")[0] ?? "blocked"],
      `waiting on a person: ${def.n} ${def.name}`,
    );
    this.requestApproval(task, def.n, "escalation", summary, ctx);
    return "stop";
  }

  /** How many times a step has started since the last time a person answered an escalation. */
  private attemptsSince(task: Task, n: number, ctx: DaemonContext): number {
    const answered = ctx.store
      .approvals({ taskId: task.id })
      .filter((a) => a.kind === "escalation" && a.decidedAt !== undefined)
      .at(-1)?.decidedAt;
    return ctx.store
      .events({ taskId: task.id, types: ["step.started"] })
      .filter((e) => (e.data["step"] as Step).n === n && e.at >= (answered ?? 0)).length;
  }

  private writeArtifact(dir: string, def: StepDef, text: string): void {
    if (def.writes) writeFileSync(join(dir, def.writes), text);
  }

  private async writeState(
    task: Task,
    pipeline: Pipeline,
    ctx: DaemonContext,
    blockers: string[],
    next: string,
  ): Promise<void> {
    const fresh = ctx.store.task(task.id) ?? task;
    const files = await ctx.git.changedFiles(task.slug).catch(() => []);
    writeState(ctx.repoRoot, {
      task: fresh,
      pipeline,
      steps: ctx.store.steps(task.id),
      mode: this.modeOf(task, ctx),
      files,
      blockers,
      next,
    });
  }
}

const MAX_REUSE_LOOKUPS = 25;

/** Lines where `name` is defined in the tracked files, as `file:line:text`. */
function grepDefinition(cwd: string, name: string): Promise<string[]> {
  const pattern = `(function|class|def|func|const)[[:space:]]+${name}([^A-Za-z0-9_]|$)`;
  return new Promise((resolve) => {
    execFile(
      "git",
      ["grep", "-n", "-E", pattern],
      { cwd, maxBuffer: 4 * 1024 * 1024 },
      (_error, stdout) => {
        resolve(stdout.split("\n").filter(Boolean));
      },
    );
  });
}

/** Paths a task changed or added, from its diff against the base. */
function changedFiles(changed: { diff: string; untracked: readonly { path: string }[] }): string[] {
  const inDiff = [...changed.diff.matchAll(/^diff --git a\/.+ b\/(.+)$/gm)].map((m) => m[1] ?? "");
  return [...inDiff, ...changed.untracked.map((f) => f.path)].filter(Boolean);
}
