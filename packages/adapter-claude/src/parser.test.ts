import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FIXTURES_DIR, FIXTURE_CLI_VERSION } from "@nestwork/testkit";
import { StreamParser } from "./parser.js";

const load = (name: string) =>
  readFileSync(join(FIXTURES_DIR, `claude-${FIXTURE_CLI_VERSION}`, `${name}.jsonl`), "utf8")
    .split("\n")
    .filter(Boolean);

function parseAll(name: string) {
  const skipped: string[] = [];
  const parser = new StreamParser({ onUnknown: (reason) => skipped.push(reason) });
  const events = load(name).flatMap((line) => parser.parse(line));
  return { events, skipped, parser };
}

describe("StreamParser on real recordings", () => {
  it("maps a plain run to started, message, usage, result", () => {
    const { events, skipped, parser } = parseAll("plain");
    expect(events.map((e) => e.type)).toEqual([
      "run.started",
      "run.message",
      "run.usage",
      "run.result",
    ]);
    expect(skipped).toEqual([]);
    expect(parser.sessionId).toBeTruthy();
    expect(events[0]?.data).toMatchObject({ model: "claude-haiku-5-5", cliVersion: "2.1.346" });
    expect(events[2]?.data).toMatchObject({ status: "allowed", fiveHour: 0.48, sevenDay: 0.21 });
    expect(events[3]?.data).toMatchObject({ isError: false, result: "pong", usageLimit: false });
  });

  it("maps a tool call and its result", () => {
    const { events } = parseAll("tool");
    const tools = events.filter((e) => e.type === "run.tool").map((e) => e.data);
    expect(tools[0]).toMatchObject({ phase: "call", name: "Read" });
    expect(tools[1]).toMatchObject({ phase: "result", isError: false });
    expect(tools[0]?.["toolUseId"]).toBe(tools[1]?.["toolUseId"]);
  });

  it("reports a permission denial and lists it on the result", () => {
    const { events } = parseAll("denied");
    expect(
      events.find((e) => e.type === "run.tool" && e.data["phase"] === "denied")?.data,
    ).toMatchObject({
      name: "Write",
    });
    const result = events.find((e) => e.type === "run.result");
    expect(result?.data["denials"]).toHaveLength(1);
  });

  it("marks an interrupted run as an error result", () => {
    const { events } = parseAll("interrupted");
    expect(events.at(-1)?.data).toMatchObject({
      isError: true,
      subtype: "error_during_execution",
      terminalReason: "aborted_streaming",
    });
  });

  it("maps api_retry to run.retry with the error name", () => {
    const retries = parseAll("synthetic-retry").events.filter((e) => e.type === "run.retry");
    expect(retries.map((e) => e.data["error"])).toEqual(["rate_limit", "rate_limit"]);
    expect(retries[0]?.data).toMatchObject({ attempt: 1, maxRetries: 3, errorStatus: 429 });
  });

  it("flags a usage-limit failure", () => {
    const last = parseAll("synthetic-usage-limit").events.at(-1);
    expect(last?.data).toMatchObject({ isError: true, usageLimit: true, apiErrorStatus: 429 });
  });

  it("logs and skips unknown event types and fields", () => {
    const { events, skipped } = parseAll("synthetic-unknown");
    expect(skipped).toEqual(['unknown event type "hologram"']);
    expect(events.map((e) => e.type)).toContain("run.result");
  });
});

describe("StreamParser on bad input", () => {
  it("skips blank lines, non-JSON and non-objects without throwing", () => {
    const skipped: string[] = [];
    const parser = new StreamParser({ onUnknown: (reason) => skipped.push(reason) });
    expect(parser.parse("")).toEqual([]);
    expect(parser.parse("{not json")).toEqual([]);
    expect(parser.parse("[1,2]")).toEqual([]);
    expect(skipped).toEqual(["not json", "not an object"]);
  });

  it("clips long tool output", () => {
    const parser = new StreamParser();
    const line = JSON.stringify({
      type: "user",
      message: { content: [{ type: "tool_result", tool_use_id: "t", content: "x".repeat(5000) }] },
    });
    const output = parser.parse(line)[0]?.data["output"] as string;
    expect(output.length).toBeLessThan(2100);
  });
});
