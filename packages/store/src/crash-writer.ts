// Child process for the kill-and-restart test: appends events forever and
// prints each sequence number only after the append has been committed.
import { EventStore } from "./store.js";
import { sampleTask } from "./test-helpers.js";

const path = process.argv[2];
if (!path) throw new Error("usage: crash-writer <db path>");

const store = EventStore.open(path);
for (let i = 0; ; i++) {
  const task = store.queueTask(sampleTask(`t${i}`));
  const event = store.append({ type: "task.started", taskId: task.id });
  process.stdout.write(`${event.seq}\n`);
}
