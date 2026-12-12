// Entry used by tests (and bundled for `owl up`): run one daemon for the repo in argv[2].
import { runDaemon } from "./main.js";

const repoRoot = process.argv[2];
if (!repoRoot) throw new Error("usage: daemon-process <repo root>");
const daemon = await runDaemon({ repoRoot });
await daemon.stopped;
process.exit(0);
