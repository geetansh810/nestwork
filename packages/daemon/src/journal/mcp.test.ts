import { PassThrough } from "node:stream";
import { describe, expect, it } from "vitest";
import { serveJournalMcp } from "./mcp.js";

async function converse(messages: object[]) {
  const input = new PassThrough();
  const output = new PassThrough();
  let written = "";
  output.on("data", (chunk) => (written += String(chunk)));
  const served = serveJournalMcp(input, output, (query, files) =>
    Promise.resolve(`${query} in ${files.join(",")}`),
  );
  input.end(messages.map((m) => JSON.stringify(m)).join("\n") + "\nnot json\n");
  await served;
  return written
    .trim()
    .split("\n")
    .map((l) => JSON.parse(l) as { id: number; result?: unknown; error?: { code: number } });
}

describe("journal MCP server", () => {
  it("initialises, lists its one tool and answers a search", async () => {
    const replies = await converse([
      { id: 0, method: "server/discover" },
      { id: 1, method: "initialize", params: { protocolVersion: "2025-11-25" } },
      { method: "notifications/initialized" },
      { id: 2, method: "tools/list" },
      {
        id: 3,
        method: "tools/call",
        params: { name: "search", arguments: { query: "themes", files: ["a.ts"] } },
      },
    ]);
    expect(replies.map((r) => r.id)).toEqual([0, 1, 2, 3]);
    expect(replies[0]?.error?.code).toBe(-32601);
    expect(replies[1]?.result).toMatchObject({ protocolVersion: "2025-11-25" });
    expect(replies[2]?.result).toMatchObject({ tools: [{ name: "search" }] });
    expect(replies[3]?.result).toEqual({ content: [{ type: "text", text: "themes in a.ts" }] });
  });
});
