import { mkdtempSync, mkdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { scores } from "../src/scores";
import { writeScore } from "../src/server/media/score";
import { ff } from "../src/server/media/process";
const tmp = mkdtempSync(join(tmpdir(), "heirloom-listen-"));
try {
  mkdirSync("public/music", { recursive: true });
  for (const mood of scores) {
    const wav = join(tmp, mood.id + ".wav");
    await writeScore(mood, 360, wav, new AbortController().signal);
    await ff([
      "-i",
      wav,
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-movflags",
      "+faststart",
      join("public/music", mood.id + ".m4a"),
    ]);
  }
} finally {
  rmSync(tmp, { force: true, recursive: true });
}
