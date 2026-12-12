import { connect, type Socket } from "node:net";
import { JSONRPC, type RpcResponse } from "./rpc-protocol.js";

export class RpcCallError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "RpcCallError";
  }
}

type Pending = { resolve: (value: unknown) => void; reject: (error: Error) => void };
type NotificationHandler = (params: unknown) => void;

export class RpcClient {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private readonly handlers = new Map<string, NotificationHandler[]>();
  private buffer = "";

  private constructor(private readonly socket: Socket) {
    socket.setEncoding("utf8");
    socket.on("data", (chunk: string) => this.onData(chunk));
    socket.on("close", () => this.failAll(new Error("Connection to the daemon closed")));
    socket.on("error", (error) => this.failAll(error));
  }

  static connect(path: string): Promise<RpcClient> {
    return new Promise((resolve, reject) => {
      const socket = connect(path);
      socket.once("error", reject);
      socket.once("connect", () => {
        socket.off("error", reject);
        resolve(new RpcClient(socket));
      });
    });
  }

  call<T = unknown>(method: string, params?: unknown): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.socket.write(`${JSON.stringify({ jsonrpc: JSONRPC, id, method, params })}\n`);
    });
  }

  on(method: string, handler: NotificationHandler): void {
    this.handlers.set(method, [...(this.handlers.get(method) ?? []), handler]);
  }

  close(): void {
    this.socket.destroy();
  }

  private onData(chunk: string): void {
    this.buffer += chunk;
    const lines = this.buffer.split("\n");
    this.buffer = lines.pop() ?? "";
    for (const line of lines)
      if (line.trim()) this.dispatch(JSON.parse(line) as Record<string, unknown>);
  }

  private dispatch(message: Record<string, unknown>): void {
    if (typeof message["method"] === "string") {
      for (const handler of this.handlers.get(message["method"]) ?? []) handler(message["params"]);
      return;
    }
    const response = message as unknown as RpcResponse;
    const pending = typeof response.id === "number" ? this.pending.get(response.id) : undefined;
    if (!pending || typeof response.id !== "number") return;
    this.pending.delete(response.id);
    if (response.error) {
      pending.reject(
        new RpcCallError(response.error.code, response.error.message, response.error.data),
      );
    } else {
      pending.resolve(response.result);
    }
  }

  private failAll(error: Error): void {
    for (const pending of this.pending.values()) pending.reject(error);
    this.pending.clear();
  }
}

/** True when a daemon is answering on the socket. */
export async function isDaemonUp(path: string): Promise<boolean> {
  try {
    const client = await RpcClient.connect(path);
    client.close();
    return true;
  } catch {
    return false;
  }
}
