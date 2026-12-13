import { basename } from "node:path";
import { loadNotify, publish, removeNotify, setupNotify } from "@nestwork/daemon";
import { CliError, ok, type CommandResult } from "../result.js";

const ACTIONS = ["setup", "test", "off"] as const;

export interface NotifyOptions {
  server?: string;
  token?: string;
  detail?: boolean;
  buttons?: boolean;
}

export async function runNotify(
  cwd: string,
  action = "setup",
  options: NotifyOptions = {},
): Promise<CommandResult> {
  if (!(ACTIONS as readonly string[]).includes(action))
    throw new CliError(`Use one of: ${ACTIONS.join(", ")}`);
  if (action === "off") {
    removeNotify();
    return ok("Phone notifications are off.", {});
  }
  if (action === "test") {
    const settings = loadNotify();
    if (!settings) throw new CliError("Not set up yet. Run: owl notify setup");
    await publish(settings, {
      title: `${basename(cwd)}: test`,
      message: "Nestwork can reach your phone.",
    });
    return ok("Sent. Check your phone.", {});
  }
  const settings = setupNotify(options);
  const text = [
    "In the ntfy app on your phone, subscribe to this topic:",
    "",
    `  ${settings.topic}`,
    `  server: ${settings.server}`,
    "",
    "Anyone who knows the topic can read your notifications and press their buttons.",
    "Keep it to yourself.",
    settings.detail
      ? "Plan and summary text is sent to the ntfy server."
      : "Only task titles are sent. Add --detail to send plan and summary text.",
    "",
    "Then run: owl notify test",
  ].join("\n");
  return ok(text, { topic: settings.topic, server: settings.server });
}
