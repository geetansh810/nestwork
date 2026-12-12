export const JSONRPC = "2.0";

export const ERR = {
  parse: -32700,
  invalidRequest: -32600,
  methodNotFound: -32601,
  invalidParams: -32602,
  internal: -32603,
  /** An understood request that cannot be done, e.g. nothing is waiting for approval. */
  app: -32000,
} as const;

export interface RpcRequest {
  jsonrpc: "2.0";
  id?: number | string | null;
  method: string;
  params?: unknown;
}

export interface RpcError {
  code: number;
  message: string;
  data?: unknown;
}

export interface RpcResponse {
  jsonrpc: "2.0";
  id: number | string | null;
  result?: unknown;
  error?: RpcError;
}

export class RpcFailure extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "RpcFailure";
  }
}

/** A request that cannot be carried out; clients show the message as is. */
export const appError = (message: string) => new RpcFailure(ERR.app, message);

export const MAX_MESSAGE_BYTES = 4 * 1024 * 1024;
