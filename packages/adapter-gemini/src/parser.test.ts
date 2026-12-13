import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildArgs } from "./args.js";
import { GeminiParser } from "./parser.js";

const replay = (name: string) => {
  const file = new URL(`../../testkit/fixtures/gemini-0.73.0/${name}.jsonl`, import.meta.url);
  const parser = new GeminiParser();
  const events = readFileSync(file, "utf8")
    .split("\n")
    .flatMap((line) => parser.parse(line));
  return { parser, events, result: events.find((e) => e.type === "run.result")?.data };
};

describe("gemini output recorded from 0.73.0", () => {
  it("joins the answer and reads the tokens", () => {
    const { parser, result } = replay("text");
    expect(parser.sessionId).toMatch(/^[0-9a-f-]{36}$/);
    expect(result).toMatchObject({
      isError: false,
      resultText: "Done. ok",
      tokensIn: 360,
      tokensOut: 90,
    });
  });

  it("shows a write, and one refused in plan mode", () => {
    const tools = (name: string) =>
      replay(name)
        .events.filter((e) => e.type === "run.tool")
        .map((e) => e.data);
    expect(tools("write")).toMatchObject([
      { phase: "call", name: "write_file" },
      { phase: "result", isError: false },
    ]);
    expect(tools("plan-denied")[1]).toMatchObject({ phase: "result", isError: true });
  });

  it("reports a failed run", () => {
    const { result } = replay("failed");
    expect(result).toMatchObject({ isError: true });
    expect(String(result?.["terminalReason"])).toContain("the request was refused");
  });

  it("uses plan mode for read-only steps and always loads the policy", () => {
    const args = buildArgs({ cwd: ".", prompt: "-x", readOnly: true, policyFile: "/p.toml" });
    expect(args[0]).toBe("--prompt=-x");
    expect(args).toEqual(expect.arrayContaining(["plan", "--policy", "/p.toml"]));
  });
});
