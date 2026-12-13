import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { parse, stringify } from "yaml";
import { z } from "zod";

export const NTFY_SERVER = "https://ntfy.sh";
/** ntfy allows 64 characters; this leaves room for the reply suffix. */
const TOPIC_BYTES = 16;
const SECRET_BYTES = 32;

const LOCAL = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Anything but this machine must be https: the token and the answers travel on it. */
const serverUrl = z
  .url()
  .refine(
    (v) => {
      const url = new URL(v);
      return url.protocol === "https:" || LOCAL.has(url.hostname);
    },
    { message: "must be an https address" },
  )
  .transform((v) => v.replace(/\/+$/, ""));

export const NotifySchema = z
  .object({
    server: serverUrl.default(NTFY_SERVER),
    /** Whoever knows it can read the notifications, so it is treated like a password. */
    topic: z.string().regex(/^[-\w]{16,56}$/, "16 to 56 letters, digits, - or _"),
    /** Signs the buttons; it never leaves this file. */
    secret: z.string().min(32),
    /** An ntfy access token, for a protected or self-hosted topic. */
    token: z.string().min(1).optional(),
    /** Approve and reject from the notification. */
    buttons: z.boolean().default(true),
    /** Send the plan or summary text too, which puts it on the ntfy server. */
    detail: z.boolean().default(false),
  })
  .strict();

export type NotifySettings = z.output<typeof NotifySchema>;

/** Per developer, outside every repo: a project can neither read it in git nor redirect it. */
export const notifyPath = (home = homedir()) => join(home, ".nestwork", "notify.yaml");

export function loadNotify(home?: string): NotifySettings | undefined {
  const file = notifyPath(home);
  if (!existsSync(file)) return undefined;
  const result = NotifySchema.safeParse(parse(readFileSync(file, "utf8")));
  if (result.success) return result.data;
  const issue = result.error.issues[0];
  throw new Error(`${file}: ${issue?.path.join(".")}: ${issue?.message}`);
}

/** Writes new settings. An existing topic is kept, so phones stay subscribed. */
export function setupNotify(
  options: {
    server?: string | undefined;
    token?: string | undefined;
    detail?: boolean | undefined;
    buttons?: boolean | undefined;
  },
  home?: string,
): NotifySettings {
  const old = loadNotify(home);
  const settings = NotifySchema.parse({
    server: options.server ?? old?.server,
    topic: old?.topic ?? `owl-${randomBytes(TOPIC_BYTES).toString("hex")}`,
    secret: old?.secret ?? randomBytes(SECRET_BYTES).toString("hex"),
    token: options.token ?? old?.token,
    detail: options.detail ?? old?.detail,
    buttons: options.buttons ?? old?.buttons,
  });
  const file = notifyPath(home);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, stringify(settings), { mode: 0o600 });
  // An existing file keeps its old mode unless told otherwise.
  chmodSync(file, 0o600);
  return settings;
}

export const removeNotify = (home?: string) => rmSync(notifyPath(home), { force: true });
