import type { EventStore } from "@nestwork/store";

/** Fewer tasks than this say too little to call a skill weak. */
export const HEALTH_MIN_TASKS = 5;
/** Redone work in this share of a skill's tasks is worth a look. */
export const WEAK_REWORK_RATE = 0.5;

export interface SkillHealth {
  skill: string;
  tasks: number;
  /** Tasks using it where a review or a check sent work back, or that failed. */
  reworked: number;
  reworkedTasks: number[];
  weak: boolean;
}

/**
 * How often work went back in tasks that loaded each skill. A skill shared by every task
 * scores like the average: this points at where to look, not at what is to blame.
 */
export function skillHealth(store: EventStore): SkillHealth[] {
  const used = new Map<string, Set<number>>();
  for (const event of store.events({ types: ["run.tool"] })) {
    const input = event.data["input"] as { skill?: unknown } | undefined;
    if (event.data["name"] !== "Skill" || typeof input?.skill !== "string") continue;
    if (event.taskId === undefined) continue;
    const name = input.skill.replace(/^nestwork:/, "");
    used.set(name, (used.get(name) ?? new Set()).add(event.taskId));
  }
  const reworked = new Set(
    store
      .events({ types: ["step.verdict", "gate.failed", "task.failed"] })
      .filter((e) => e.type !== "step.verdict" || e.data["verdict"] !== "APPROVE")
      .flatMap((e) => (e.taskId === undefined ? [] : [e.taskId])),
  );
  return [...used]
    .map(([skill, tasks]) => {
      const back = [...tasks].filter((id) => reworked.has(id));
      return {
        skill,
        tasks: tasks.size,
        reworked: back.length,
        reworkedTasks: back,
        weak: tasks.size >= HEALTH_MIN_TASKS && back.length / tasks.size >= WEAK_REWORK_RATE,
      };
    })
    .sort((a, b) => b.reworked / b.tasks - a.reworked / a.tasks || a.skill.localeCompare(b.skill));
}
