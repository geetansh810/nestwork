import type { ServiceFactory } from "./context.js";
import { libraryService } from "./library-watcher.js";
import { pacerService } from "./pacer/pacer.js";
import { PipelineExecutor } from "./pipeline/engine.js";
import { pipelineService } from "./pipeline/reconcile.js";
import { schedulerService } from "./scheduler/scheduler.js";

/** The services `owl up` runs. */
export function defaultServices(): ServiceFactory[] {
  return [
    libraryService(),
    pacerService(),
    pipelineService(),
    schedulerService({ executor: new PipelineExecutor() }),
  ];
}
