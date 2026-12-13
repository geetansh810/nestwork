import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { StreamParser } from "@nestwork/adapter-claude";
import type { Run, Transcript } from "@nestwork/core";
import type { EventStore } from "@nestwork/store";
import { logsDir } from "./paths.js";

const PROMPT_PREVIEW_LINES = 60;
const LINE_CHARS = 200;

const inputFile = (repoRoot: string, runId: string) => join(logsDir(repoRoot), `${runId}.input.md`);
const outputFile = (repoRoot: string, runId: string) =>
  join(logsDir(repoRoot), `${runId}.stdout.log`);

/** Keeps what a run was given, which the output log does not hold. */
export function saveRunInput(
  repoRoot: string,
  runId: string,
  input: { prompt: string; system: string; allowed: string[]; disallowed: string[] },
): void {
  mkdirSync(logsDir(repoRoot), { recursive: true });
  writeFileSync(
    inputFile(repoRoot, runId),
    [
      `Allowed tools: ${input.allowed.join(", ") || "none"}`,
      `Denied tools: ${input.disallowed.join(", ") || "none"}`,
      "",
      "## Prompt",
      input.prompt,
      "",
      "## Added to the system prompt",
      input.system,
    ].join("\n"),
  );
}

const read = (file: string) => (existsSync(file) ? readFileSync(file, "utf8") : undefined);

const oneLine = (value: unknown) => {
  const text = (typeof value === "string" ? value : (JSON.stringify(value) ?? ""))
    .replace(/\s+/g, " ")
    .trim();
  return text.length > LINE_CHARS ? `${text.slice(0, LINE_CHARS)}…` : text;
};

/** The one argument that says what a tool call was about. */
function subject(input: unknown): string {
  if (!input || typeof input !== "object") return oneLine(input ?? "");
  const data = input as Record<string, unknown>;
  const key = ["file_path", "command", "pattern", "query", "skill"].find((k) => data[k]);
  return oneLine(key ? data[key] : data);
}

function header(run: Run): string {
  return `${run.agent} · step ${run.step} · ${run.model} · task ${run.taskId}`;
}

/** What the agent said and did, in order, from the raw log. */
export function replayRun(repoRoot: string, run: Run): Transcript {
  const raw = read(outputFile(repoRoot, run.id));
  if (raw === undefined) {
    return { title: header(run), lines: ["The log of this run is no longer on disk."] };
  }
  const parser = new StreamParser();
  const lines: string[] = [];
  for (const event of raw.split("\n").flatMap((l) => parser.parse(l))) {
    const data = event.data as Record<string, unknown>;
    if (event.type === "run.message") {
      lines.push(...String(data["text"]).split("\n"));
    } else if (event.type === "run.tool" && data["phase"] === "call") {
      lines.push(`> ${String(data["name"])} ${subject(data["input"])}`);
    } else if (event.type === "run.tool" && data["phase"] === "result") {
      const first = oneLine(String(data["output"]).split("\n")[0] ?? "");
      lines.push(`  ${data["isError"] ? "failed: " : "= "}${first}`);
    } else if (event.type === "run.tool" && data["phase"] === "denied") {
      lines.push(`  denied: ${String(data["toolName"] ?? data["name"] ?? "a tool")}`);
    } else if (event.type === "run.result") {
      lines.push("", `Ended: ${String(data["subtype"] ?? "done")}`);
    }
  }
  return { title: header(run), lines: lines.length ? lines : ["The agent produced no output."] };
}

/** Why a run went the way it did: what it was, what it was given and how it ended. */
export function explainRun(store: EventStore, repoRoot: string, run: Run): Transcript {
  const events = store.events({ taskId: run.taskId });
  const own = events.filter((e) => e.runId === run.id);
  const tools = own.filter((e) => e.type === "run.tool" && e.data["phase"] === "call");
  const denied = own.filter((e) => e.type === "run.tool" && e.data["phase"] === "denied");
  // Notes are recorded just before the run they were put into.
  const startSeq = events.find((e) => e.type === "run.started" && e.runId === run.id)?.seq ?? 0;
  const given = events
    .filter((e) => e.type === "journal.used" && e.seq < startSeq && e.data["step"] === run.step)
    .at(-1);
  const entries = store.journal();
  const notes = ((given?.data["ids"] as number[] | undefined) ?? [])
    .map((id) => entries.find((e) => e.id === id))
    .filter((e) => e !== undefined);
  const verdict = events
    .filter((e) => e.type === "step.verdict" && e.seq > startSeq && e.data["n"] === run.step)
    .at(0);

  const counts = new Map<string, number>();
  for (const call of tools) {
    const name = String(call.data["name"]);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const input = read(inputFile(repoRoot, run.id))?.split("\n") ?? [];

  return {
    title: header(run),
    lines: [
      "## Who and what",
      `Agent: ${run.role} from the ${run.source} definition${run.agentFileHash ? ` (file ${run.agentFileHash})` : ""}`,
      `Model: ${run.model}${run.routedBecause ? `, because: ${run.routedBecause}` : ""}`,
      "",
      "## What it was told",
      ...(notes.length
        ? ["Journal notes it was given:", ...notes.map((n) => `- ${n.kind}: ${n.text}`)]
        : ["No journal notes."]),
      "",
      "## What it did",
      counts.size ? [...counts].map(([name, n]) => `${name} x${n}`).join(", ") : "No tool calls.",
      ...(denied.length ? [`Refused: ${denied.length} tool calls`] : []),
      ...(verdict ? [`Verdict: ${String(verdict.data["verdict"])}`] : []),
      `Ended: ${run.endedAt === undefined ? "still running" : `exit ${run.exit ?? "by signal"}`}, ${run.tokensIn + run.tokensOut} tokens`,
      "",
      "## Its input",
      ...(input.length
        ? [
            ...input.slice(0, PROMPT_PREVIEW_LINES),
            ...(input.length > PROMPT_PREVIEW_LINES
              ? [`… the rest is in ${inputFile(repoRoot, run.id)}`]
              : []),
          ]
        : ["Not saved for this run."]),
    ],
  };
}

/** The run asked about: by id, or the task's latest one, optionally at a step. */
export function findRun(
  store: EventStore,
  query: { runId?: string; taskId?: number; step?: number },
): Run | undefined {
  if (query.runId) return store.run(query.runId);
  if (query.taskId === undefined) return undefined;
  return store
    .runs(query.taskId)
    .filter((r) => query.step === undefined || r.step === query.step)
    .at(-1);
}
