import type { AdapterEvent } from "./events.js";

type Json = Record<string, unknown>;

export const MAX_TEXT_CHARS = 2000;
export const MAX_TOOL_INPUT_CHARS = 1000;
const USAGE_LIMIT_STATUS = 429;

export interface ParserOptions {
  /** Called for lines and event types we do not understand; they are skipped, never fatal. */
  onUnknown?: (reason: string, line: string) => void;
}

const isObject = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);
const str = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined);
const num = (value: unknown): number | undefined => (typeof value === "number" ? value : undefined);

function clip(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function clipInput(input: unknown): unknown {
  const text = JSON.stringify(input) ?? "";
  return text.length > MAX_TOOL_INPUT_CHARS ? clip(text, MAX_TOOL_INPUT_CHARS) : input;
}

function contentBlocks(message: unknown): Json[] {
  if (!isObject(message) || !Array.isArray(message["content"])) return [];
  return message["content"].filter(isObject);
}

function toolResultText(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .filter(isObject)
      .map((part) => str(part["text"]) ?? "")
      .join("");
  }
  return "";
}

/** Turns one line of `stream-json` output into zero or more Nestwork events. */
export class StreamParser {
  /** Last session id seen; the daemon needs it to pause and resume. */
  sessionId: string | undefined;
  sawResult = false;

  constructor(private readonly options: ParserOptions = {}) {}

  parse(line: string): AdapterEvent[] {
    const text = line.trim();
    if (!text) return [];

    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch {
      this.options.onUnknown?.("not json", text);
      return [];
    }
    if (!isObject(parsed)) {
      this.options.onUnknown?.("not an object", text);
      return [];
    }

    this.sessionId = str(parsed["session_id"]) ?? this.sessionId;
    const type = str(parsed["type"]);
    const subtype = str(parsed["subtype"]);

    switch (type) {
      case "system":
        return this.system(parsed, subtype, text);
      case "assistant":
        return this.assistant(parsed);
      case "user":
        return this.user(parsed);
      case "rate_limit_event":
        return this.rateLimit(parsed);
      case "result":
        return this.result(parsed);
      default:
        this.options.onUnknown?.(`unknown event type "${type ?? ""}"`, text);
        return [];
    }
  }

  private system(event: Json, subtype: string | undefined, line: string): AdapterEvent[] {
    switch (subtype) {
      case "init":
        return [
          {
            type: "run.started",
            data: {
              sessionId: str(event["session_id"]),
              model: str(event["model"]),
              tools: Array.isArray(event["tools"]) ? event["tools"] : [],
              permissionMode: str(event["permissionMode"]),
              apiKeySource: str(event["apiKeySource"]),
              cliVersion: str(event["claude_code_version"]),
              capabilities: Array.isArray(event["capabilities"]) ? event["capabilities"] : [],
            },
          },
        ];
      case "api_retry":
        return [
          {
            type: "run.retry",
            data: {
              attempt: num(event["attempt"]),
              maxRetries: num(event["max_retries"]),
              delayMs: num(event["retry_delay_ms"]),
              errorStatus: num(event["error_status"]),
              error: str(event["error"]),
            },
          },
        ];
      case "permission_denied":
        return [{ type: "run.tool", data: { phase: "denied", ...denialFields(event) } }];
      case "thinking_tokens":
      case "commands_changed":
        return [];
      default:
        this.options.onUnknown?.(`unknown system subtype "${subtype ?? ""}"`, line);
        return [];
    }
  }

  private assistant(event: Json): AdapterEvent[] {
    const parentToolUseId = str(event["parent_tool_use_id"]) ?? null;
    const out: AdapterEvent[] = [];
    for (const block of contentBlocks(event["message"])) {
      if (block["type"] === "tool_use") {
        out.push({
          type: "run.tool",
          data: {
            phase: "call",
            toolUseId: str(block["id"]),
            name: str(block["name"]),
            input: clipInput(block["input"]),
            parentToolUseId,
          },
        });
      } else if (block["type"] === "text") {
        out.push({
          type: "run.message",
          data: { text: clip(str(block["text"]) ?? "", MAX_TEXT_CHARS), parentToolUseId },
        });
      }
    }
    return out;
  }

  private user(event: Json): AdapterEvent[] {
    const parentToolUseId = str(event["parent_tool_use_id"]) ?? null;
    return contentBlocks(event["message"])
      .filter((block) => block["type"] === "tool_result")
      .map((block) => ({
        type: "run.tool" as const,
        data: {
          phase: "result",
          toolUseId: str(block["tool_use_id"]),
          isError: block["is_error"] === true,
          output: clip(toolResultText(block["content"]), MAX_TEXT_CHARS),
          parentToolUseId,
        },
      }));
  }

  private rateLimit(event: Json): AdapterEvent[] {
    const info = event["rate_limit_info"];
    if (!isObject(info)) return [];
    const windows = isObject(info["unifiedWindows"]) ? info["unifiedWindows"] : {};
    const utilisation = (name: string): number | undefined => {
      const window = windows[name];
      return isObject(window) ? num(window["utilization"]) : undefined;
    };
    return [
      {
        type: "run.usage",
        data: {
          status: str(info["status"]),
          fiveHour: utilisation("five_hour"),
          sevenDay: utilisation("seven_day"),
          resetsAt: num(info["resetsAt"]),
        },
      },
    ];
  }

  private result(event: Json): AdapterEvent[] {
    this.sawResult = true;
    const usage = isObject(event["usage"]) ? event["usage"] : {};
    const apiErrorStatus = num(event["api_error_status"]);
    const isError = event["is_error"] === true;
    const resultText = str(event["result"]) ?? "";
    return [
      {
        type: "run.result",
        data: {
          sessionId: str(event["session_id"]),
          subtype: str(event["subtype"]),
          isError,
          result: clip(resultText, MAX_TEXT_CHARS),
          // Full text for step files. Callers keep it out of the event log.
          resultText,
          structuredOutput: isObject(event["structured_output"])
            ? event["structured_output"]
            : undefined,
          tokensIn:
            (num(usage["input_tokens"]) ?? 0) + (num(usage["cache_creation_input_tokens"]) ?? 0),
          cacheReadTokens: num(usage["cache_read_input_tokens"]) ?? 0,
          tokensOut: num(usage["output_tokens"]) ?? 0,
          costUsd: num(event["total_cost_usd"]) ?? 0,
          numTurns: num(event["num_turns"]),
          durationMs: num(event["duration_ms"]),
          terminalReason: str(event["terminal_reason"]),
          apiErrorStatus,
          usageLimit:
            isError && (apiErrorStatus === USAGE_LIMIT_STATUS || /usage limit/i.test(resultText)),
          denials: Array.isArray(event["permission_denials"]) ? event["permission_denials"] : [],
        },
      },
    ];
  }
}

function denialFields(event: Json): Json {
  return {
    name: str(event["tool_name"]),
    toolUseId: str(event["tool_use_id"]),
    message: clip(str(event["message"]) ?? "", MAX_TEXT_CHARS),
  };
}
