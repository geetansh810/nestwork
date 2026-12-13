import * as vscode from "vscode";
import type { RpcClient } from "../../daemon/src/rpc-client.js";
import { connectFrom, snapshot } from "./daemon.js";
import { describeRow, groups, statusText, type Group, type Row } from "./model.js";

/** Events arrive in bursts while an agent works; one redraw covers a burst. */
const REDRAW_DELAY_MS = 500;
/** How often to look for a daemon that is not there yet. */
const RECONNECT_MS = 5000;
const ANSWERED_BY = "vscode";

type Node = Group | Row;
const isGroup = (node: Node): node is Group => "rows" in node;

class Tasks implements vscode.TreeDataProvider<Node> {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChangeTreeData = this.changed.event;
  private groups: Group[] = [];

  set(next: Group[]): void {
    this.groups = next;
    this.changed.fire();
  }

  getChildren(node?: Node): Node[] {
    if (!node) return this.groups;
    return isGroup(node) ? node.rows : [];
  }

  getTreeItem(node: Node): vscode.TreeItem {
    if (isGroup(node))
      return new vscode.TreeItem(
        node.label,
        node.open
          ? vscode.TreeItemCollapsibleState.Expanded
          : vscode.TreeItemCollapsibleState.Collapsed,
      );
    const item = new vscode.TreeItem(node.label);
    item.description = node.description;
    item.contextValue = node.kind;
    item.command = { command: "nestwork.show", title: "Show", arguments: [node] };
    return item;
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const tree = new Tasks();
  const bar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
  bar.command = "nestwork.tasks.focus";
  let client: RpcClient | undefined;
  let pending: NodeJS.Timeout | undefined;

  const disconnect = () => {
    client?.close();
    client = undefined;
    tree.set([]);
    bar.hide();
  };

  const refresh = async () => {
    try {
      if (!client) {
        const folder = vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
        client = folder ? await connectFrom(folder) : undefined;
        if (!client) return disconnect();
        client.on("event", () => later());
        await client.call("events.subscribe", {});
      }
      const data = await snapshot(client);
      tree.set(groups(data));
      bar.text = statusText(data);
      bar.show();
    } catch {
      // The daemon stopped; the timer looks for it again.
      disconnect();
    }
  };

  const later = () => {
    pending ??= setTimeout(() => {
      pending = undefined;
      void refresh();
    }, REDRAW_DELAY_MS);
  };

  const send = async (method: string, params: Record<string, unknown>) => {
    try {
      await client?.call(method, params);
    } catch (error) {
      void vscode.window.showErrorMessage(error instanceof Error ? error.message : String(error));
    }
    await refresh();
  };

  const commands: Record<string, (row: Row) => unknown> = {
    refresh: () => refresh(),
    show: async (row) => {
      const document = await vscode.workspace.openTextDocument({
        content: describeRow(row),
        language: "markdown",
      });
      await vscode.window.showTextDocument(document, { preview: true });
    },
    approve: async (row) => {
      if (!row.approval) return;
      // An approval can push code, so the question is shown again before the yes.
      const yes = await vscode.window.showWarningMessage(
        `Approve the ${row.approval.kind} for "${row.label}"?`,
        { modal: true, detail: row.approval.summary },
        "Approve",
      );
      if (yes) await send("approve", { target: row.taskId, by: ANSWERED_BY });
    },
    reject: async (row) => {
      const feedback = await vscode.window.showInputBox({
        prompt: `What should change in "${row.label}"?`,
        ignoreFocusOut: true,
      });
      if (feedback) await send("reject", { target: row.taskId, by: ANSWERED_BY, feedback });
    },
    pause: (row) => send("pause", { target: row.taskId }),
    resume: (row) => send("resume", { target: row.taskId }),
  };

  const timer = setInterval(() => {
    if (!client) void refresh();
  }, RECONNECT_MS);

  context.subscriptions.push(
    vscode.window.registerTreeDataProvider("nestwork.tasks", tree),
    bar,
    ...Object.entries(commands).map(([name, run]) =>
      vscode.commands.registerCommand(`nestwork.${name}`, run),
    ),
    {
      dispose: () => {
        clearInterval(timer);
        clearTimeout(pending);
        client?.close();
      },
    },
  );
  void refresh();
}
