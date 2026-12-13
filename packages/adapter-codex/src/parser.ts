import type { AdapterEvent, LineParser } from "@nestwork/adapter-claude";

const MAX_TEXT_CHARS = 4000;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null;
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const clip = (text: string) => text.slice(0, MAX_TEXT_CHARS);

/** The CLI's item, seen as a tool call. */
function toolOf(item: Json): { name: string; input: Json } | undefined {
  switch (item["type"]) {
    case "command_execution":
      return { name: "Bash", input: { command: clip(str(item["command"]) ?? "") } };
    case "file_change": {
      const changes = Array.isArray(item["changes"]) ? item["changes"].filter(isObject) : [];
      return { name: "Edit", input: { file_path: changes.map((c) => c["path"]).join(", ") } };
    }
    case "mcp_tool_call":
      return { name: str(item["tool"]) ?? "mcp", input: {} };
    default:
      return undefined;
  }
}

export interface ParserOptions {
  onUnknown?: (reason: string, line: string) => void;
}

/** Reads `codex exec --json`. Anything unknown is reported and skipped. */
export class CodexParser implements LineParser {
  sessionId: string | undefined;
  sawResult = false;
  private answer = "";

  constructor(private readonly options: ParserOptions = {}) {}

  parse(line: string): AdapterEvent[] {
    const text = line.trim();
    if (!text) return [];
    let event: unknown;
    try {
      event = JSON.parse(text);
    } catch {
      this.options.onUnknown?.("not JSON", text);
      return [];
    }
    if (!isObject(event)) return [];
    switch (event["type"]) {
      case "thread.started":
        this.sessionId = str(event["thread_id"]);
        return [{ type: "run.started", data: { sessionId: this.sessionId } }];
      case "item.started":
      case "item.completed":
        return this.item(event, event["type"] === "item.completed", text);
      case "turn.completed":
        return [this.result(event["usage"], false)];
      case "turn.failed": {
        const error = isObject(event["error"]) ? str(event["error"]["message"]) : undefined;
        this.answer = error ?? "the turn failed";
        return [this.result(undefined, true)];
      }
      // `turn.failed` follows an error and carries the same message.
      case "error":
      case "turn.started":
      case "item.updated":
        return [];
      default:
        this.options.onUnknown?.(`unknown event type "${String(event["type"])}"`, text);
        return [];
    }
  }

  private item(event: Json, done: boolean, line: string): AdapterEvent[] {
    const item = event["item"];
    if (!isObject(item)) return [];
    if (item["type"] === "agent_message") {
      if (!done) return [];
      this.answer = str(item["text"]) ?? "";
      return [{ type: "run.message", data: { text: clip(this.answer) } }];
    }
    if (item["type"] === "reasoning") return [];
    const tool = toolOf(item);
    if (!tool) {
      // Includes the CLI's own warnings, which arrive as items of type "error".
      this.options.onUnknown?.(`item of type "${String(item["type"])}"`, line);
      return [];
    }
    const toolUseId = str(item["id"]);
    if (!done) return [{ type: "run.tool", data: { phase: "call", toolUseId, ...tool } }];
    return [
      {
        type: "run.tool",
        data: {
          phase: "result",
          toolUseId,
          isError: item["status"] === "failed",
          output: clip(str(item["aggregated_output"]) ?? ""),
        },
      },
    ];
  }

  private result(usage: unknown, isError: boolean): AdapterEvent {
    this.sawResult = true;
    const u = isObject(usage) ? usage : {};
    const cached = num(u["cached_input_tokens"]);
    return {
      type: "run.result",
      data: {
        sessionId: this.sessionId,
        isError,
        result: clip(this.answer),
        resultText: this.answer,
        // Counted as for claude: what was read back from the cache is not spent again.
        tokensIn: Math.max(0, num(u["input_tokens"]) - cached),
        cacheReadTokens: cached,
        tokensOut: num(u["output_tokens"]),
        costUsd: 0,
        ...(isError && { terminalReason: clip(this.answer) }),
      },
    };
  }
}
