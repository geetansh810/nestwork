import type { ViewModel } from "../model/types.js";
import { SAMPLE_STATE } from "./sample-state.js";

/** The story drawn in the designs, for `owl dash --demo` and snapshot tests. */
export const demoModel = (): ViewModel => structuredClone(SAMPLE_STATE) as unknown as ViewModel;
