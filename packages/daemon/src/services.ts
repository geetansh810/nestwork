import type { ServiceFactory } from "./context.js";
import { journalService } from "./journal/service.js";
import { mergeService } from "./merge/service.js";
import { libraryService } from "./library-watcher.js";
import { notifyService } from "./notify/service.js";
import { organisationService } from "./organisation/service.js";
import { pacerService } from "./pacer/pacer.js";
import { PipelineExecutor } from "./pipeline/engine.js";
import { pipelineService } from "./pipeline/reconcile.js";
import { schedulerService } from "./scheduler/scheduler.js";

/** The services `owl up` runs. */
export function defaultServices(): ServiceFactory[] {
  return [
    libraryService(),
    journalService(),
    organisationService(),
    notifyService(),
    mergeService(),
    pacerService(),
    pipelineService(),
    schedulerService({ executor: new PipelineExecutor() }),
  ];
}
