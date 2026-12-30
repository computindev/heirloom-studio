import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
export function fixture() {
  const dir = mkdtempSync(join(tmpdir(), "heirloom-"));
  const folder = join(dir, "inputs", "Prueba");
  mkdirSync(folder, { recursive: true });
  function create(source: string, name: string, audio = false) {
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      source,
      ...(audio ? ["-f", "lavfi", "-i", "sine=frequency=600:d=4"] : []),
      join(folder, name),
    ]);
  }
  create("color=c=red:s=160x300:r=30:d=4", "A.mp4");
  create("testsrc2=s=320x180:r=25:d=4", "B.mp4", true);
  create("testsrc2=s=320x180:r=30:d=1", "C.mp4");
  create("sine=frequency=230:d=10", "../Test.wav");
  writeFileSync(join(folder, "D.mp4"), "corrupt");
  return {
    IMPORT_ROOT: join(dir, "inputs"),
    WORKSPACE_ROOT: join(dir, "work"),
  };
}
