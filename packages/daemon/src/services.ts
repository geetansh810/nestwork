import type { ServiceFactory } from "./context.js";
import { pacerService } from "./pacer/pacer.js";
import { schedulerService } from "./scheduler/scheduler.js";

/** The services `owl up` runs. The pipeline engine joins this list in later steps. */
export function defaultServices(): ServiceFactory[] {
  return [pacerService(), schedulerService()];
}
