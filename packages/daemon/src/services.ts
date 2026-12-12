import type { ServiceFactory } from "./context.js";
import { schedulerService } from "./scheduler/scheduler.js";

/** The services `owl up` runs. The pacer and pipeline engine join this list in later steps. */
export function defaultServices(): ServiceFactory[] {
  return [schedulerService()];
}
