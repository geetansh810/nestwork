import type { NotifySettings } from "./settings.js";

const REQUEST_TIMEOUT_MS = 10_000;

export const replyTopic = (s: NotifySettings) => `${s.topic}-reply`;

const authHeaders = (s: NotifySettings): Record<string, string> =>
  s.token ? { Authorization: `Bearer ${s.token}` } : {};

export interface Notification {
  title: string;
  message: string;
  /** Button label and the reply it sends back. */
  buttons?: { label: string; reply: string }[];
}

export async function publish(s: NotifySettings, note: Notification): Promise<void> {
  const actions = note.buttons?.map(({ label, reply }) => ({
    action: "http",
    label,
    url: `${s.server}/${replyTopic(s)}`,
    method: "POST",
    body: reply,
    clear: true,
    ...(s.token && { headers: authHeaders(s) }),
  }));
  const response = await fetch(s.server, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...authHeaders(s) },
    body: JSON.stringify({
      topic: s.topic,
      title: note.title,
      message: note.message,
      ...(actions && { actions }),
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`ntfy answered ${response.status}`);
}

/** Replies the server still holds from `since` (Unix seconds) on. */
export async function readReplies(s: NotifySettings, since: number): Promise<string[]> {
  const response = await fetch(`${s.server}/${replyTopic(s)}/json?poll=1&since=${since}`, {
    headers: authHeaders(s),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`ntfy answered ${response.status}`);
  return (await response.text()).split("\n").flatMap((line) => {
    try {
      const entry = JSON.parse(line) as { event?: unknown; message?: unknown };
      return entry.event === "message" && typeof entry.message === "string" ? [entry.message] : [];
    } catch {
      return [];
    }
  });
}
