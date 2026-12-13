import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { NESTWORK_DIR } from "@nestwork/core";

export const MCP_SERVER = "journal";
export const MCP_TOOL = "search";
/** The name an agent's tool list uses for the search tool. */
export const JOURNAL_TOOL = `mcp__${MCP_SERVER}__${MCP_TOOL}`;

const PROTOCOL_VERSION = "2025-06-18";
const METHOD_NOT_FOUND = -32601;

export type SearchFn = (query: string, files: string[]) => Promise<string>;

const TOOL = {
  name: MCP_TOOL,
  description:
    "Search the notes earlier agents left about this repo: findings, past failures and decisions. Use it before investigating something that may already be known.",
  inputSchema: {
    type: "object",
    properties: {
      query: { type: "string", description: "What you want to know about" },
      files: { type: "array", items: { type: "string" }, description: "Repo-relative paths" },
    },
    required: ["query"],
  },
};

interface Request {
  id?: number | string;
  method?: string;
  params?: { protocolVersion?: string; name?: string; arguments?: Record<string, unknown> };
}

/** Writes the `--mcp-config` file that starts the search server next to this daemon. */
export function writeMcpConfig(repoRoot: string, cli = process.argv[1] ?? ""): string {
  const dir = join(repoRoot, NESTWORK_DIR, "cache");
  mkdirSync(dir, { recursive: true });
  const file = join(dir, "mcp.json");
  const server = { command: process.execPath, args: [cli, "__journal-mcp", "--repo", repoRoot] };
  writeFileSync(file, JSON.stringify({ mcpServers: { [MCP_SERVER]: server } }));
  return file;
}

/** The part of the Model Context Protocol one read-only tool needs, one JSON message per line. */
export function serveJournalMcp(
  input: Readable,
  output: Writable,
  search: SearchFn,
): Promise<void> {
  const send = (message: object) =>
    output.write(`${JSON.stringify({ jsonrpc: "2.0", ...message })}\n`);

  const handle = async (request: Request) => {
    const { id, method, params } = request;
    // Notifications carry no id and get no answer.
    if (id === undefined) return;
    if (method === "initialize") {
      return send({
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? PROTOCOL_VERSION,
          capabilities: { tools: {} },
          serverInfo: { name: MCP_SERVER, version: "0.0.0" },
        },
      });
    }
    if (method === "ping") return send({ id, result: {} });
    if (method === "tools/list") return send({ id, result: { tools: [TOOL] } });
    if (method === "tools/call" && params?.name === MCP_TOOL) {
      const query = String(params.arguments?.["query"] ?? "");
      const files = params.arguments?.["files"];
      try {
        const text = await search(query, Array.isArray(files) ? files.map(String) : []);
        return send({ id, result: { content: [{ type: "text", text }] } });
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        return send({
          id,
          result: { content: [{ type: "text", text: reason }], isError: true },
        });
      }
    }
    send({ id, error: { code: METHOD_NOT_FOUND, message: `unknown method ${method}` } });
  };

  return new Promise((resolve) => {
    const lines = createInterface({ input, crlfDelay: Infinity });
    let queue = Promise.resolve();
    lines.on("line", (line) => {
      let request: Request;
      try {
        request = JSON.parse(line) as Request;
      } catch {
        return;
      }
      queue = queue.then(async () => {
        await handle(request);
      });
    });
    lines.on("close", () => void queue.then(resolve));
  });
}
