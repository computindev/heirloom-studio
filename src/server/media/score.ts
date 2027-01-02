import { dirname } from "node:path";
import { checkSpace } from "./space";
import { open } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import type { Mood } from "../../scores";
import { performanceOf } from "../../music/performance";
export { compose } from "../../music/performance";

export async function writeScore(
  mood: Mood,
  frames: number,
  path: string,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { bpm, header, blocks, bytes } = performanceOf(mood, frames);
  await checkSpace(dirname(path), bytes, "score");
  const file = await open(path, "wx", 0o600);
  try {
    await file.writeFile(header);
    let count = 0;
    for (const block of blocks()) {
      signal.throwIfAborted();
      await file.writeFile(block);
      if (count++ % 16 === 0) await setImmediate();
    }
  } finally {
    await file.close();
  }
  return bpm;
}
