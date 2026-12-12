/** Something the person can ask the dashboard to do: from the palette, a suggestion or a key. */
export type Command =
  | { type: "approve"; task: number }
  | { type: "rejectOpen"; task: number }
  | { type: "pause"; task: number }
  | { type: "resume"; task: number }
  | { type: "undo"; task: number }
  | { type: "retry"; title: string }
  | { type: "open"; agent: string }
  | { type: "mode"; mode: "step" | "gated" | "night" }
  | { type: "page"; page: number }
  | { type: "newTask" }
  | { type: "help" }
  | { type: "quit" };
