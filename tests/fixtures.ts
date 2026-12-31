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

// Ten distinct inputs, including a rotated smartphone-style clip, HEVC and
// non-uniform timestamps. Convert HLG and reject PQ without a known matrix.
export function tenClips(env: ReturnType<typeof fixture>) {
  const src = join(env.IMPORT_ROOT, "Prueba");
  const dir = join(env.IMPORT_ROOT, "Viaje");
  mkdirSync(dir);
  const create = (file: string, ...args: string[]) =>
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      ...args,
      join(dir, file + ".mp4"),
    ]);
  create(
    "A",
    "-display_rotation",
    "90",
    "-i",
    join(src, "B.mp4"),
    "-c",
    "copy",
  );
  create(
    "B",
    "-i",
    join(src, "A.mp4"),
    "-c:v",
    "libx265",
    "-x265-params",
    "pools=none:frame-threads=1:log-level=error",
  );
  create(
    "C",
    "-i",
    join(src, "B.mp4"),
    "-an",
    "-vf",
    "select='if(lt(t,2),not(mod(n,2)),1)'",
    "-fps_mode",
    "vfr",
  );
  create(
    "HDR",
    "-i",
    join(src, "B.mp4"),
    "-an",
    "-c:v",
    "libx264",
    "-x264-params",
    "transfer=smpte2084",
  );
  create(
    "HLG",
    "-i",
    join(src, "B.mp4"),
    "-an",
    "-vf",
    "zscale=primariesin=709:matrixin=709:transferin=709:primaries=2020:matrix=2020_ncl:transfer=arib-std-b67,format=yuv420p10le",
    "-c:v",
    "libx265",
    "-x265-params",
    "pools=none:frame-threads=1:log-level=error",
    "-preset",
    "ultrafast",
    "-color_primaries",
    "bt2020",
    "-color_trc",
    "arib-std-b67",
    "-colorspace",
    "bt2020nc",
  );
  for (let i = 1; i < 7; i++)
    create(
      "X" + i,
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=160x90:r=30:d=2",
      "-vf",
      "hue=h=" + i * 35,
    );
}
