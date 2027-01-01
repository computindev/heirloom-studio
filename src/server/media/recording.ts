import { privateTags } from "./metadata";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../../schemas/commands";
import type { Edl } from "../../schemas/contracts";
import { checkWind, withWind } from "../../wind";
import { artifact, inside, jobScratch } from "../jobs/db";
import { trackEncoder } from "../render/ffmpeg";
import { auditionDigest } from "./editing-files";
import { fingerprint } from "./ingest";
import { unchangedFile } from "./verified";
import { ff, probe } from "./process";

// Audition the actual deliverable AAC, including final gain and peak control.
// Only the proxy supplies pictures. A normal MP4 edit list preserves the
// audio priming interval. Neither output is published to the movie library.
export async function auditionRecording(
  p: Project,
  edl: Edl,
  reduce: boolean,
  signal: AbortSignal,
) {
  const clip = p.catalog!.clips[0];
  const musicId = p.grid?.musicHash;
  if (!musicId || !/^[a-f0-9]{64}\.(wav|mp3)$/.test(musicId)) throw Error();
  const finish = withWind(
    p.finish ?? { color: "natural", dissolve: false, title: "", credit: "" },
    reduce,
  );
  checkWind(p, edl, finish);
  const path = (id: string) => inside(artifact(p, ""), artifact(p, id));
  const checks = [unchangedFile(path(musicId))];
  if ((await fingerprint(path(musicId), signal)) !== musicId.split(".")[0])
    throw Error();
  const sums = new Map<string, string>();
  for (const id of [clip.proxyId, clip.clipId + ".wav"]) {
    const file = path(id);
    checks.push(unchangedFile(file));
    sums.set(id, await fingerprint(file, signal));
  }
  if (auditionDigest(clip, (id) => sums.get(id)!) !== p.fieldRecording)
    throw Error();
  const tmp = jobScratch(p);
  try {
    const track = join(tmp.path, "audition.m4a");
    await trackEncoder({ ...p, finish }, tmp.path)(
      { edl, musicId },
      track,
      signal,
    );
    const dest = join(tmp.path, "preview.mp4");
    await ff(
      [
        "-xerror",
        "-i",
        path(clip.proxyId),
        "-i",
        track,
        "-map",
        "0:v:0",
        "-map",
        "1:a:0",
        "-vf",
        "trim=end_frame=" + edl.durationFrames + ",setpts=PTS-STARTPTS",
        "-r",
        "30",
        "-fps_mode",
        "cfr",
        "-c:v",
        "libx264",
        "-threads",
        "1",
        "-preset",
        "veryfast",
        "-bf",
        "0",
        "-crf",
        "21",
        "-maxrate",
        "1500k",
        "-bufsize",
        "3000k",
        "-c:a",
        "copy",
        ...privateTags,
        "-movie_timescale",
        "48000",
        "-movflags",
        "+faststart",
        dest,
      ],
      signal,
    );
    const { video, audio, fps } = await probe(dest, signal);
    if (
      fps !== 30 ||
      Number(video?.nb_frames) !== edl.durationFrames ||
      audio?.codec_name !== "aac" ||
      audio.channels !== 2 ||
      statSync(dest).size > 48 * 1024 * 1024
    )
      throw Error("La prueba no coincide con la grabación.");
    for (const check of checks) check();
    return readFileSync(dest);
  } finally {
    tmp.release();
  }
}
