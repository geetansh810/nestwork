import type { ViewModel } from "../model/types.js";
import { SAMPLE_STATE } from "./sample-state.js";

/** The story drawn in the designs, for `owl dash --demo` and snapshot tests. */
export function demoModel(): ViewModel {
  const { approvalExample, ...rest } = structuredClone(SAMPLE_STATE) as unknown as ViewModel & {
    approvalExample: ViewModel["approvals"][number];
  };
  return {
    ...rest,
    daemon: "on",
    approvals: [approvalExample],
    // The narrow design (05) shows the selected agent's output; the sample state has none.
    output: {
      "fe-dev-1": [{ text: "running vitest --changed" }, { text: "18 passed", ok: true }],
    },
  };
}
