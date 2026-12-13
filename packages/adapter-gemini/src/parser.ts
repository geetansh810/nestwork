import type { AdapterEvent, LineParser } from "@nestwork/adapter-claude";

const MAX_TEXT_CHARS = 4000;

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null;
const str = (v: unknown) => (typeof v === "string" ? v : undefined);
const num = (v: unknown) => (typeof v === "number" ? v : 0);
const clip = (text: string) => text.slice(0, MAX_TEXT_CHARS);

export interface ParserOptions {
  onUnknown?: (reason: string, line: string) => void;
}

/** Reads `gemini --output-format stream-json`. Anything unknown is reported and skipped. */
export class GeminiParser implements LineParser {
  sessionId: string | undefined;
  sawResult = false;
  /** The answer arrives in pieces; a tool call ends the piece being written. */
  private writing = "";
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
      case "init":
        this.sessionId = str(event["session_id"]);
        return [
          {
            type: "run.started",
            data: { sessionId: this.sessionId, model: str(event["model"]) },
          },
        ];
      case "message":
        if (event["role"] === "assistant") this.writing += str(event["content"]) ?? "";
        return [];
      case "tool_use":
        return [
          ...this.flush(),
          {
            type: "run.tool",
            data: {
              phase: "call",
              toolUseId: str(event["tool_id"]),
              name: str(event["tool_name"]),
              input: isObject(event["parameters"]) ? event["parameters"] : {},
            },
          },
        ];
      case "tool_result": {
        const error = isObject(event["error"]) ? str(event["error"]["message"]) : undefined;
        return [
          {
            type: "run.tool",
            data: {
              phase: "result",
              toolUseId: str(event["tool_id"]),
              isError: event["status"] === "error",
              output: clip(str(event["output"]) ?? error ?? ""),
            },
          },
        ];
      }
      case "result":
        return [...this.flush(), this.result(event)];
      default:
        this.options.onUnknown?.(`unknown event type "${String(event["type"])}"`, text);
        return [];
    }
  }

  private flush(): AdapterEvent[] {
    if (!this.writing) return [];
    this.answer = this.writing;
    this.writing = "";
    return [{ type: "run.message", data: { text: clip(this.answer) } }];
  }

  private result(event: Json): AdapterEvent {
    this.sawResult = true;
    const stats = isObject(event["stats"]) ? event["stats"] : {};
    const cached = num(stats["cached"]);
    const isError = event["status"] !== "success";
    const error = isObject(event["error"]) ? str(event["error"]["message"]) : undefined;
    const answer = isError ? (error ?? "the run failed") : this.answer;
    return {
      type: "run.result",
      data: {
        sessionId: this.sessionId,
        isError,
        result: clip(answer),
        resultText: answer,
        tokensIn: Math.max(0, num(stats["input_tokens"]) - cached),
        cacheReadTokens: cached,
        tokensOut: num(stats["output_tokens"]),
        costUsd: 0,
        ...(isError && { terminalReason: clip(answer) }),
      },
    };
  }
}
