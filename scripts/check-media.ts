import "dotenv/config";
import { Effect } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { NodeServices } from "@effect/platform-node";

const check = Effect.gen(function* () {
  const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
  for (const bin of [
    process.env.FFPROBE_PATH || "ffprobe",
    process.env.FFMPEG_PATH || "ffmpeg",
  ]) {
    const code = yield* spawner.exitCode(ChildProcess.make(bin, ["-version"]));
    if (code !== 0) return yield* Effect.fail(new Error(bin));
  }
}).pipe(Effect.timeout("10 seconds"), Effect.provide(NodeServices.layer));
await Effect.runPromise(check);
