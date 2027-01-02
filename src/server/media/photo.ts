import { privateTags } from "./metadata";
import { copyFileSync, existsSync, readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../../schemas/commands";
import { artifact, atomic, inside, root } from "../jobs/db";
import { unchangedFile, sha256 } from "../archive/files";
import { changedRecording } from "./editing-files";
import { longPhotoFrames } from "../../photo-time";
import { ff, probe } from "./process";
import { normalize } from "./normalize";
import { shotFeatures, representativeFrames } from "./visual";

// One decode gives the album its lightweight preview, analysis, poster and
// a single lossless normalized frame. Unused photos never become full movies.
export async function indexPhoto(
  input: string[],
  filter: string,
  clipId: string,
  temp: (id: string) => string,
  portrait: boolean,
  signal: AbortSignal,
  prefix = "",
  tags: readonly string[] = privateTags,
) {
  const master = clipId + "-still.mkv",
    proxyId = clipId + "-6.mp4",
    rgb = temp("samples.rgb");
  const keyframeIds = [1, 2, 3].map((n) => clipId + "-6-" + n + ".jpg");
  const graph =
    "[0:v:0]" +
    prefix +
    "split[view][sample];[view]" +
    filter +
    ",split=3[full][preview][image];" +
    "[preview]scale=-2:480,tpad=stop_mode=clone:stop=119,fps=1[proxy];" +
    "[image]scale=" +
    (portrait ? "540:960" : "960:540") +
    "[poster];" +
    "[sample]scale=32:18:flags=area,format=rgb24,tpad=stop_mode=clone:stop=15[rgb]";
  await ff(
    [
      ...input,
      "-filter_complex",
      graph,
      "-map",
      "[full]",
      "-frames:v",
      "1",
      "-c:v",
      "ffv1",
      // Omit random Matroska IDs so a missing still can be rebuilt exactly.
      "-fflags",
      "+bitexact",
      "-threads",
      "1",
      ...tags,
      temp(master),
      "-map",
      "[proxy]",
      "-frames:v",
      "4",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-pix_fmt",
      "yuv420p",
      ...tags,
      temp(proxyId),
      "-map",
      "[poster]",
      "-frames:v",
      "1",
      "-q:v",
      "3",
      "-threads",
      "1",
      ...tags,
      temp(keyframeIds[0]),
      "-map",
      "[rgb]",
      "-frames:v",
      "16",
      "-threads",
      "1",
      "-f",
      "rawvideo",
      rgb,
    ],
    signal,
  );
  const pixels = readFileSync(rgb);
  if (pixels.length !== 16 * 32 * 18 * 3) throw Error("Foto ilegible.");
  for (const id of keyframeIds.slice(1))
    copyFileSync(temp(keyframeIds[0]), temp(id));
  return {
    ...shotFeatures(pixels, 120),
    photoRgb: pixels.subarray(0, 32 * 18 * 3).toString("base64"),
    frames: 120,
    proxyId,
    keyframeIds,
    sampleFrames: representativeFrames(pixels, 120),
    encoder: "ffv1",
    wavId: null,
    audioOffsetSamples: 0,
  };
}

export const photoMovie = (clipId: string, extended: boolean) =>
  clipId + (extended ? "-hold.mov" : ".mov");

// A playable browser proxy alone is not an export source. Check the file
// the worker will actually read before committing the owner's first choice.
export function photoInput(p: Project, clipId: string, extended: boolean) {
  const mov = artifact(p, photoMovie(clipId, extended));
  const pinnedStill =
    p.editingDigests?.[clipId] &&
    p.catalog?.clips.some(
      (c) => c.clipId === clipId && c.proxyId.endsWith("-6.mp4"),
    );
  const input =
    !pinnedStill && existsSync(mov) ? mov : artifact(p, clipId + "-still.mkv");
  return unchangedFile(inside(root, input));
}

export async function preparePhoto(
  p: Project,
  tmp: string,
  clipId: string,
  signal: AbortSignal,
  confirmMaster: () => void,
  extended = false,
) {
  const frames = extended ? longPhotoFrames : 120;
  const key = clipId + (extended ? "-hold" : "");
  const file = artifact(p, photoMovie(clipId, extended));
  const record = artifact(p, key + "-photo-encoder.json");
  const evidence = p.evidence?.[clipId];
  // A held frame is a replaceable derivative of a single lossless still.
  // Earlier cache entries had only an encoder name, never a digest.
  const clip = p.catalog?.clips.find((c) => c.clipId === clipId);
  const pin = clip?.proxyId.endsWith("-6.mp4")
    ? p.editingDigests?.[clipId]
    : undefined;
  const master = artifact(p, clipId + "-still.mkv");
  // Retain the preflight identity even if the photo waited for an encoder.
  // A rejected job must never leave a valid receipt for a replacement.
  confirmMaster();
  function check(file: string) {
    const verify = unchangedFile(file);
    return () => {
      try {
        verify();
      } catch {
        throw Error(changedRecording);
      }
    };
  }
  if (pin && existsSync(file) && existsSync(record)) {
    try {
      const prior = JSON.parse(readFileSync(record, "utf8"));
      if (
        prior?.pin === pin &&
        prior.frames === frames &&
        (prior.encoder === "videotoolbox" || prior.encoder === "libx264")
      ) {
        const verify = check(file);
        if ((await sha256(file, signal)) === prior.sha256) {
          verify();
          if (evidence) evidence.encoder = prior.encoder;
          return verify;
        }
      }
    } catch {
      signal.throwIfAborted();
    }
  }
  if (!pin && existsSync(file)) {
    if (evidence?.encoder === "ffv1" && existsSync(record)) {
      const prior = JSON.parse(readFileSync(record, "utf8"));
      if (prior === "videotoolbox" || prior === "libx264")
        evidence.encoder = prior;
    }
    return;
  }
  if (!existsSync(master))
    throw Error("Falta la copia de la foto. Vuelve a importar el álbum.");
  const dest = join(tmp, key + ".mov");
  const encoder = await normalize(
    [
      "-xerror",
      "-i",
      master,
      "-vf",
      `setpts=PTS-STARTPTS,tpad=stop_mode=clone:stop=${frames - 1},setpts=N/(30*TB)`,
      "-r",
      "30",
    ],
    ["-frames:v", String(frames), ...privateTags, dest],
    false,
    signal,
  );
  const result = await probe(dest, signal);
  if (Number(result.video?.nb_frames) !== frames || result.fps !== 30)
    throw Error("No se pudo preparar la fotografía seleccionada.");
  const receipt = pin
    ? { encoder, frames, pin, sha256: await sha256(dest, signal) }
    : encoder;
  confirmMaster();
  renameSync(dest, file);
  atomic(record, receipt);
  if (evidence) evidence.encoder = encoder;
  return pin ? check(file) : undefined;
}
