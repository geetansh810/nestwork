import type { Approval, Task } from "@nestwork/core";
import type { EventStore } from "@nestwork/store";

/** Records a person's answer, from whichever place they gave it. */
export function answerApproval(
  store: EventStore,
  task: Task,
  approval: Approval,
  answer: { decision: "approved" | "rejected"; by: string; feedback?: string | undefined },
): void {
  store.append({
    type: "approval.given",
    taskId: task.id,
    data: {
      id: approval.id,
      decision: answer.decision,
      by: answer.by,
      ...(answer.feedback !== undefined && { feedback: answer.feedback }),
    },
  });
  // The pipeline engine continues or re-runs the step when it sees the event;
  // a rejected task goes back to the queue so the step can run again.
  store.append({
    type: "task.state",
    taskId: task.id,
    data: { state: "queued", after: `approval.${answer.decision}` },
  });
}
