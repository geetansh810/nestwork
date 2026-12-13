import type { TaskVm, ViewModel, VmState } from "../model/types.js";

/** Header, the line under it, the rule over the bottom bar and the bar itself. */
export const SHELL_ROWS = 4;
const METER_ROWS = 1;
/** A blank line and a heading, before every section but the meters. */
const SECTION_ROWS = 2;
/** A blank line, the titled rule and the actions: the least a preview can be. */
const PREVIEW_CHROME_ROWS = 3;
const MIN_PREVIEW_LINES = 1;
const MAX_PREVIEW_LINES = 8;
const MAX_QUEUE_ROWS = 3;
const MAX_MERGE_ROWS = 3;
const MAX_RECENT_ROWS = 4;

const ORDER: Record<VmState, number> = {
  needsYou: 0,
  running: 1,
  paused: 2,
  failed: 3,
  queued: 4,
  done: 5,
};

/** The list in the order it is drawn and moved through: what waits on the person comes first. */
export const orderedTasks = (vm: ViewModel): TaskVm[] =>
  [...vm.tasks].sort((a, b) => ORDER[a.state] - ORDER[b.state]);

export interface OverviewPlan {
  tasks: TaskVm[];
  /** Tasks left out below or above the ones shown. */
  hidden: number;
  /** Text lines of the selected task's preview; -1 when there is no room for one. */
  previewLines: number;
  queueRows: number;
  mergeRows: number;
  recentRows: number;
}

/** Rows the list takes: a line per task and a heading for each state present. */
const listHeight = (tasks: TaskVm[], hidden: boolean) =>
  tasks.length + SECTION_ROWS * new Set(tasks.map((t) => t.state)).size + (hidden ? 1 : 0);

/**
 * Fits the screen into the rows there are. The list comes first and scrolls with the selection;
 * then the preview, the queue, the merge queue and the recent lines take what is left.
 */
export function planOverview(vm: ViewModel, rows: number, selected = 0): OverviewPlan {
  const all = orderedTasks(vm);
  const body = rows - SHELL_ROWS - METER_ROWS;
  const listRoom = body - (all.length ? PREVIEW_CHROME_ROWS + MIN_PREVIEW_LINES : 0);

  let start = 0;
  let end = all.length;
  const fits = () => listHeight(all.slice(start, end), end - start < all.length) <= listRoom;
  while (end - start > 1 && !fits()) {
    if (end - 1 > selected) end--;
    else start++;
  }
  const tasks = all.slice(start, end);
  const hidden = all.length - tasks.length;
  let left = body - (all.length ? listHeight(tasks, hidden > 0) : SECTION_ROWS);

  let previewLines = -1;
  if (tasks.length && left >= PREVIEW_CHROME_ROWS) {
    previewLines = Math.min(MAX_PREVIEW_LINES, left - PREVIEW_CHROME_ROWS);
    left -= PREVIEW_CHROME_ROWS + previewLines;
  }
  const take = (wanted: number) => {
    const given = Math.max(0, Math.min(wanted, left - SECTION_ROWS));
    if (given > 0) left -= SECTION_ROWS + given;
    return given;
  };
  const queueRows = take(Math.min(vm.queue.length, MAX_QUEUE_ROWS));
  const mergeRows = take(Math.min(vm.mergeQueue.length, MAX_MERGE_ROWS));
  const recentRows = take(Math.min(vm.workLog.length, MAX_RECENT_ROWS));
  return { tasks, hidden, previewLines, queueRows, mergeRows, recentRows };
}
