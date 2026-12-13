import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Command } from "./command.js";
import type { EnqueueReply } from "./actions.js";
import type { StartPageVm } from "./types.js";

const HOME_FILE = ".nestwork/home.json";
const MORNING_END = 12;
const AFTERNOON_END = 18;

/** What the start page remembers between sessions, per developer. */
export interface HomeState {
  lastRequest: string;
  reply: string;
  /** When the person last closed the dashboard, as epoch milliseconds. */
  lastSeen: number;
}

export const emptyHome = (): HomeState => ({ lastRequest: "", reply: "", lastSeen: 0 });

export function readHome(repoRoot: string): HomeState {
  const file = join(repoRoot, HOME_FILE);
  if (!existsSync(file)) return emptyHome();
  try {
    return { ...emptyHome(), ...(JSON.parse(readFileSync(file, "utf8")) as Partial<HomeState>) };
  } catch {
    return emptyHome();
  }
}

export function writeHome(repoRoot: string, home: HomeState): void {
  const file = join(repoRoot, HOME_FILE);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(home, null, 2));
}

export function greeting(now: Date, name: string): string {
  const hour = now.getHours();
  const part = hour < MORNING_END ? "morning" : hour < AFTERNOON_END ? "afternoon" : "evening";
  return `Good ${part}${name ? `, ${name}` : ""}.`;
}

/** `6:10 pm` */
export function clockTime(at: number): string {
  const d = new Date(at);
  const hour = d.getHours();
  return `${hour % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${hour < 12 ? "am" : "pm"}`;
}

/** Owlly's reply to a request: what the pipeline will do and where it stops for the person. */
export function describeReply(reply: EnqueueReply): string {
  const stops = reply.stops.length
    ? ` and stops at ${reply.stops.join(" and at ")} for your OK`
    : " and runs without stopping";
  return `One task. ${reply.slug} takes the ${reply.track} track${stops}.`;
}

export interface SuggestionInput {
  approvals: { task: number; kind: string; slug: string }[];
  failed: { title: string; slug: string }[];
  queued: number;
  usage: { percent: number | null; pauseAt: number; pacing: string };
  blockedBy: string | null;
}

/** Two or three next actions, picked with 1 to 3, with a note on whether usage allows them. */
export function suggest(input: SuggestionInput): {
  items: string[];
  commands: Command[];
  note: string;
} {
  const items: string[] = [];
  const commands: Command[] = [];
  for (const f of input.failed.slice(0, 1)) {
    items.push(`retry ${f.slug}`);
    commands.push({ type: "retry", title: f.title });
  }
  for (const a of input.approvals.slice(0, 2)) {
    items.push(`approve ${a.slug} ${a.kind}`);
    commands.push({ type: "approve", task: a.task });
  }
  if (input.queued > 0 && items.length < 3) {
    items.push(`see the ${input.queued} queued task${input.queued === 1 ? "" : "s"}`);
    commands.push({ type: "page", page: 1 });
  }
  const used = input.usage.percent;
  const note = input.blockedBy
    ? `new runs are held: ${input.blockedBy === "agents" ? "all agent slots are busy" : `${input.blockedBy} cap`}`
    : used !== null && used >= input.usage.pauseAt
      ? `usage is at ${used}%: new runs wait`
      : items.length
        ? `usage allows ${items.length === 1 ? "it" : items.length === 2 ? "both" : "all three"}`
        : "";
  return { items, commands, note };
}

export interface StartInput {
  name: string;
  now: number;
  home: HomeState;
  tasks: { title: string; slug: string; state: string; failedReason?: string }[];
  doneSince: number;
  failedSince: number;
  waiting: { text: string; agent: string }[];
  since: { ok: boolean; text: string; note: string }[];
  status: string;
  branchesReady: number;
  suggestion: ReturnType<typeof suggest>;
}

export function buildStartPage(input: StartInput): StartPageVm {
  return {
    greeting: greeting(new Date(input.now), input.name),
    sinceYouLeft: {
      at: input.home.lastSeen ? clockTime(input.home.lastSeen) : "",
      done: input.doneSince,
      failed: input.failedSince,
      needYou: input.waiting.length,
    },
    status: input.status,
    branchesReady: input.branchesReady,
    newFindings: 0,
    waitingOnYou: input.waiting,
    since: input.since,
    suggested: input.suggestion.items,
    suggestedCommands: input.suggestion.commands,
    suggestedNote: input.suggestion.note,
    lastRequest: input.home.lastRequest,
    owllyReply: input.home.reply,
  };
}

const CHAT_STARTS =
  /^(hi|hello|hey|yo|thanks|thank you|help|what|whats|what's|how|who|why|when|where|which|can you|could you|do you|are you|is there|tell me about)\b/i;

/** Greetings and questions get an answer, not a task. Anything else is work for the agents. */
export function looksLikeChat(text: string): boolean {
  const t = text.trim();
  return t.endsWith("?") || CHAT_STARTS.test(t);
}

export const CHAT_REPLY =
  'I queue work for agents; I don\'t chat yet. Say what to change, like "add rate limiting to /login and write the tests". I plan it, ask you to approve, then build and check it. Press ? for keys, or : for commands.';
