import type { Breakpoint } from "../layout.js";
import type { ViewModel } from "../model/types.js";

/** Rows that never move: header 1, tab bar 2, meters 2, key bar 1 (the narrow meters take one). */
export const CHROME_ROWS = { header: 1, tabs: 2, meters: 2, keys: 1 } as const;
const MAX_TASK_ROWS = 9;
const MIN_TASK_ROWS = 3;
const PANEL_BORDER_ROWS = 2;
const TITLE_ROWS = 1;
const COLUMN_HEADER_ROWS = 1;
const MAX_LOG_LINES = 4;

export interface OverviewPlan {
  /** Task rows shown; the rest become a "+ n more" line. */
  taskRows: number;
  taskMore: number;
  /** Height of the tasks panel, borders included. */
  tasksHeight: number;
  /** Height of the lower area holding agents and the right column. */
  bottomHeight: number;
  agentRows: number;
  agentMore: number;
  logLines: number;
  queueRows: number;
  /** Panels of the right column that fit; needs you always does. */
  showQueue: boolean;
  showMerge: boolean;
}

const panelHeight = (rows: number, more: boolean) =>
  PANEL_BORDER_ROWS + TITLE_ROWS + COLUMN_HEADER_ROWS + rows + (more ? 1 : 0);

/**
 * Splits the rows between the panels. When space is short, the tasks panel
 * shrinks first (to 3 plus "+ n more"), then the work-log lines, then the
 * queue. Needs you is never hidden.
 */
export function planOverview(vm: ViewModel, rows: number): OverviewPlan {
  const available =
    rows - (CHROME_ROWS.header + CHROME_ROWS.tabs + CHROME_ROWS.meters + CHROME_ROWS.keys);
  const tasks = vm.tasks.length;
  const agentsFixed = PANEL_BORDER_ROWS + TITLE_ROWS + COLUMN_HEADER_ROWS;
  const logCost = (lines: number) => (lines > 0 ? 2 + lines : 0);

  const queueTotal = vm.queue.length + vm.queueMore;
  const needsHeight = PANEL_BORDER_ROWS + TITLE_ROWS + Math.max(1, vm.needsYou.length);
  const mergeHeight =
    PANEL_BORDER_ROWS + TITLE_ROWS + Math.min(Math.max(1, vm.mergeQueue.length), 3);
  const queueHeight = (shown: number) =>
    queueTotal === 0 ? 0 : PANEL_BORDER_ROWS + TITLE_ROWS + shown + (queueTotal > shown ? 1 : 0);
  const rightFull = needsHeight + queueHeight(Math.min(vm.queue.length, 3)) + mergeHeight;
  const leftFull = agentsFixed + vm.agents.length + logCost(MAX_LOG_LINES);
  const desired = Math.max(leftFull, rightFull);

  // 1. The tasks panel gives up rows first, down to three.
  let taskRows = Math.min(tasks, MAX_TASK_ROWS);
  while (taskRows > MIN_TASK_ROWS && available - panelHeight(taskRows, taskRows < tasks) < desired)
    taskRows--;
  const tasksHeight =
    tasks === 0 ? PANEL_BORDER_ROWS + TITLE_ROWS + 1 : panelHeight(taskRows, taskRows < tasks);
  const bottomHeight = Math.max(0, available - tasksHeight);

  // 2. Then the work-log lines, then agent rows (shown as "+ n more").
  let logLines = MAX_LOG_LINES;
  while (
    logLines > 0 &&
    agentsFixed + Math.min(vm.agents.length, 3) + logCost(logLines) > bottomHeight
  )
    logLines--;
  while (
    logLines > 0 &&
    agentsFixed + vm.agents.length + logCost(logLines) > bottomHeight &&
    logLines > 2
  )
    logLines--;
  // A "+ n more" line costs a row of its own.
  const agentSpace = bottomHeight - agentsFixed - logCost(logLines);
  const agentRows = Math.max(0, vm.agents.length <= agentSpace ? vm.agents.length : agentSpace - 1);

  // 3. Then the queue; needs you and the merge queue keep their rows.
  const queueSpace =
    bottomHeight - needsHeight - mergeHeight - (PANEL_BORDER_ROWS + TITLE_ROWS + 1);
  const queueRows = Math.max(0, Math.min(vm.queue.length, queueSpace));

  const queueShown = queueSpace >= 0 && queueTotal > 0;
  const rightUsed = needsHeight + (queueShown ? queueHeight(queueRows) : 0);
  const showQueue = queueShown;
  const showMerge = bottomHeight - rightUsed >= mergeHeight;

  return {
    showQueue,
    showMerge,
    taskRows,
    taskMore: tasks - taskRows,
    tasksHeight,
    bottomHeight,
    agentRows,
    agentMore: vm.agents.length - agentRows,
    logLines,
    queueRows,
  };
}

/** The agents-only list of the narrow layout: how many fit above the output lines. */
export function planNarrow(
  vm: ViewModel,
  rows: number,
): { agentRows: number; outputLines: number } {
  const available = rows - (1 + 1 + 2 + 1);
  const outputLines = Math.max(0, Math.min(6, available - vm.agents.length - 2));
  return {
    agentRows: Math.min(
      vm.agents.length,
      Math.max(1, available - (outputLines > 0 ? outputLines + 2 : 0)),
    ),
    outputLines,
  };
}

export type { Breakpoint };
