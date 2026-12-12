import { createServer, type Server, type Socket } from "node:net";
import {
  ERR,
  JSONRPC,
  MAX_MESSAGE_BYTES,
  RpcFailure,
  type RpcRequest,
  type RpcResponse,
} from "./rpc-protocol.js";

/** What a method sees of the connection it was called on. */
export interface RpcConnection {
  /** Sends a notification (a request with no id) to this client. */
  notify(method: string, params: unknown): void;
  /** Runs when the client disconnects. */
  onClose(callback: () => void): void;
}

export type RpcMethod = (params: unknown, connection: RpcConnection) => unknown | Promise<unknown>;
export type RpcMethods = Record<string, RpcMethod>;

export class RpcServer {
  private server: Server | undefined;
  private readonly sockets = new Set<Socket>();

  constructor(
    private readonly methods: RpcMethods,
    private readonly onError: (error: unknown) => void = () => undefined,
  ) {}

  listen(path: string): Promise<void> {
    return new Promise((resolve, reject) => {
      const server = createServer((socket) => this.accept(socket));
      server.once("error", reject);
      server.listen(path, () => {
        server.off("error", reject);
        this.server = server;
        resolve();
      });
    });
  }

  async close(): Promise<void> {
    for (const socket of this.sockets) socket.destroy();
    const server = this.server;
    if (!server) return;
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }

  private accept(socket: Socket): void {
    this.sockets.add(socket);
    const closeCallbacks: (() => void)[] = [];
    const send = (message: unknown) => {
      if (!socket.destroyed) socket.write(`${JSON.stringify(message)}\n`);
    };
    const connection: RpcConnection = {
      notify: (method, params) => send({ jsonrpc: JSONRPC, method, params }),
      onClose: (callback) => closeCallbacks.push(callback),
    };

    let buffer = "";
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => {
      buffer += chunk;
      if (buffer.length > MAX_MESSAGE_BYTES) {
        send(failure(null, ERR.invalidRequest, "Message too large"));
        socket.destroy();
        return;
      }
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) if (line.trim()) void this.handle(line, connection, send);
    });
    socket.on("error", this.onError);
    socket.on("close", () => {
      this.sockets.delete(socket);
      for (const callback of closeCallbacks) callback();
    });
  }

  private async handle(
    line: string,
    connection: RpcConnection,
    send: (message: unknown) => void,
  ): Promise<void> {
    let request: RpcRequest;
    try {
      request = JSON.parse(line) as RpcRequest;
    } catch {
      send(failure(null, ERR.parse, "Parse error"));
      return;
    }
    const id = request.id ?? null;
    if (request.jsonrpc !== JSONRPC || typeof request.method !== "string") {
      send(failure(id, ERR.invalidRequest, "Invalid request"));
      return;
    }
    const method = this.methods[request.method];
    if (!method) {
      if (request.id !== undefined)
        send(failure(id, ERR.methodNotFound, `Unknown method ${request.method}`));
      return;
    }
    try {
      const result = await method(request.params, connection);
      if (request.id !== undefined)
        send({ jsonrpc: JSONRPC, id, result: result ?? null } satisfies RpcResponse);
    } catch (error) {
      if (error instanceof RpcFailure) {
        send(failure(id, error.code, error.message, error.data));
      } else {
        this.onError(error);
        send(failure(id, ERR.internal, error instanceof Error ? error.message : "Internal error"));
      }
    }
  }
}

function failure(
  id: RpcResponse["id"],
  code: number,
  message: string,
  data?: unknown,
): RpcResponse {
  return { jsonrpc: JSONRPC, id, error: { code, message, ...(data !== undefined && { data }) } };
}
