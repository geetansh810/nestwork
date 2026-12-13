import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildArgs } from "./args.js";
import { CodexParser } from "./parser.js";

const replay = (name: string) => {
  const file = new URL(`../../testkit/fixtures/codex-0.177.4/${name}.jsonl`, import.meta.url);
  const parser = new CodexParser();
  const events = readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => parser.parse(line));
  return { parser, events, result: events.find((e) => e.type === "run.result")?.data };
};

describe("codex output recorded from 0.177.4", () => {
  it("reads the answer and the tokens, without the cached ones", () => {
    const { parser, result } = replay("text");
    expect(parser.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result).toMatchObject({
      isError: false,
      resultText: "Done. ok",
      tokensIn: 100,
      cacheReadTokens: 20,
      tokensOut: 30,
    });
  });

  it("shows a write the sandbox refused as a failed command", () => {
    const { events } = replay("blocked-write");
    const tools = events.filter((e) => e.type === "run.tool").map((e) => e.data);
    expect(tools[0]).toMatchObject({ phase: "call", name: "Bash" });
    expect(tools[1]).toMatchObject({ phase: "result", isError: true });
    expect(tools[1]?.["output"]).toContain("operation not permitted");
  });

  it("shows a file change as an edit", () => {
    const call = replay("file-change").events.find((e) => e.data["name"] === "Edit");
    expect(call?.data["input"]).toEqual({ file_path: "/repo/added.txt" });
  });

  it("reports a failed turn once", () => {
    const { events, result } = replay("failed");
    expect(events.filter((e) => e.type === "run.result")).toHaveLength(1);
    expect(result).toMatchObject({ isError: true });
    expect(String(result?.["terminalReason"])).toContain("the request was refused");
  });

  it("never lets a prompt pass as a flag", () => {
    const args = buildArgs({ cwd: ".", prompt: "--dangerously", readOnly: true });
    expect(args.at(-2)).toBe("--");
    expect(args).toContain("read-only");
  });
});
