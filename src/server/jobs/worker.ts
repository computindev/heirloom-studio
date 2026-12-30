import { claim, restore } from "./db";
import { processJob } from "../effect/pipeline/run";
import { setTimeout as pause } from "node:timers/promises";
const stop = new AbortController();
for (const s of ["SIGTERM", "SIGINT"]) process.on(s, () => stop.abort());
restore();
while (!stop.signal.aborted) {
  const p = claim();
  if (p) {
    const job = new AbortController();
    const cancel = () => job.abort();
    stop.signal.addEventListener("abort", cancel);
    try {
      await processJob(p, job);
    } finally {
      stop.signal.removeEventListener("abort", cancel);
    }
  } else await pause(350);
}
