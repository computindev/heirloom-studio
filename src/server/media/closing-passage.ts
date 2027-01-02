import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { jobScratch, artifact, inside } from "../jobs/db";
import type { Project } from "../../schemas/commands";
import { verifiedTake } from "./verified-take";
import { ff, probe } from "./process";
import { privateTags, viewingTags } from "./metadata";

// Do not open the neighbouring camera frames in a paused or looping player.
// The microphone is trimmed in source samples, with no score on the still.
export async function closingPassage(
  p: Project,
  photoIndex: number,
  recordingIndex: number,
  from: number,
  to: number,
  signal: AbortSignal,
) {
  const photo = p.catalog!.clips[photoIndex],
    clip = p.catalog!.clips[recordingIndex];
  const take = await verifiedTake(
    p,
    clip,
    p.editingDigests![clip.clipId],
    signal,
  );
  const image = await verifiedTake(
    p,
    photo,
    p.editingDigests![photo.clipId],
    signal,
  );
  const poster = inside(artifact(p, ""), artifact(p, photo.keyframeIds[0]));
  if (!take.audio || !photo.photo) throw Error();
  const tmp = jobScratch(p);
  const count = to - from;
  try {
    const file = join(tmp.path, "photo.mp4");
    const skip = Math.floor(from / 30);
    await ff(
      [
        "-xerror",
        "-threads",
        "1",
        "-loop",
        "1",
        "-framerate",
        "30",
        "-i",
        poster,
        "-ss",
        String(skip),
        "-i",
        take.audio,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-vf",
        "trim=end_frame=" + count + ",setpts=PTS-STARTPTS",
        "-af",
        "atrim=start_sample=" +
          (from - skip * 30) * 1600 +
          ":end_sample=" +
          (to - skip * 30) * 1600 +
          ",asetpts=PTS-STARTPTS,afade=t=out:ss=" +
          (count * 1600 - 1200) +
          ":ns=1200:curve=qsin",
        "-r",
        "30",
        "-fps_mode",
        "cfr",
        "-c:v",
        "libx264",
        "-threads",
        "1",
        "-bf",
        "0",
        "-pix_fmt",
        "yuv420p",
        "-preset",
        "veryfast",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        ...privateTags,
        "-movie_timescale",
        "48000",
        file,
      ],
      signal,
    );
    const check = await probe(file, signal, false, "mov");
    if (
      !viewingTags(check) ||
      check.fps !== 30 ||
      Number(check.video?.nb_frames) !== count ||
      check.audio?.time_base !== "1/48000" ||
      check.audio.duration_ts !== count * 1600
    )
      throw Error("La imagen y el sonido no duran lo mismo.");
    const bytes = await readFile(file, { signal });
    take.check();
    image.check();
    return bytes;
  } finally {
    tmp.release();
  }
}
