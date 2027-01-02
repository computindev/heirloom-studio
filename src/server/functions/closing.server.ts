import { Schema as S } from "effect";
import { join } from "node:path";
import { stat, readFile } from "node:fs/promises";
import { projectId } from "../archive/format";
import { sha256, unchangedFile } from "../archive/files";
import { closingChoice } from "../editorial/closing";
import { jobScratch } from "../jobs/db";
import { deliveryInputs } from "../media/delivery-inputs";
import { privateTags, viewingTags } from "../media/metadata";
import { ff, probe } from "../media/process";
import { trackEncoder } from "../render/ffmpeg";
import { currentCopy } from "./screening-copy.server";
import { local } from "./local.server";
const parse = S.decodeUnknownSync(
  S.Struct({
    projectId: S.NonEmptyString.check(S.isMaxLength(100)),
    runId: S.NonEmptyString.check(S.isMaxLength(100)),
    revision: S.Natural,
    movie: S.NonEmptyString.check(S.isMaxLength(100)),
    catalog: S.NonEmptyString.check(S.isMaxLength(100)),
    side: S.Literals(["saved", "trial", "confirm"]),
    token: S.optionalKey(S.String.check(S.isPattern(/^[0-9a-f]{64}$/))),
  }),
  { onExcessProperty: "error" },
);
const headers = {
  "Cache-Control": "private, no-store",
  "Cross-Origin-Resource-Policy": "same-origin",
  "X-Content-Type-Options": "nosniff",
};
const fail = (status: number) => new Response(null, { headers, status });
function resolve(input: ReturnType<typeof parse>) {
  const copy = currentCopy(input.projectId);
  const p = copy.project,
    choice = closingChoice(p);
  if (
    input.revision !== copy.revision ||
    input.runId !== copy.runId ||
    input.movie !== copy.movieId ||
    input.catalog !== p.edl!.catalogHash ||
    (input.side === "confirm" && input.token !== choice.token)
  )
    throw Error();
  const used = new Set(
    p.edl!.acts.flat().flatMap((c) => [c.clipId, c.cutawayPhotoId]),
  );
  const selected = p.catalog!.clips.filter((c) => used.has(c.clipId));
  if (
    selected.some(
      (c) =>
        !p.editingDigests?.[c.clipId] ||
        p.editingDigests[c.clipId] !== copy.editionDigests?.[c.clipId],
    )
  )
    throw Error();
  return { copy, p, choice, selected };
}

let busy = 0;
export async function closingTrial(req: Request, data: unknown) {
  try {
    local(req);
  } catch {
    return fail(403);
  }
  if (req.method !== "POST") return fail(405);
  if (busy >= 2) return fail(429);
  busy++;
  try {
    const input = parse(data);
    projectId(input.projectId);
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(90000)]);
    const { copy, p, choice, selected } = resolve(input);
    const film = unchangedFile(copy.file);
    if ((await sha256(copy.file, signal)) !== copy.masterSha256) throw Error();
    const musicId = p.grid!.musicHash;
    if (!/^[0-9a-f]{64}\.(wav|mp3)$/.test(musicId)) throw Error();
    const sources = await deliveryInputs(p, selected, musicId, signal);
    function check() {
      signal.throwIfAborted();
      film();
      sources.confirm();
      if (resolve(input).choice.token !== choice.token) throw Error();
    }
    check();
    if (input.side === "confirm")
      return new Response(null, { status: 204, headers });
    const { inFrame, outFrame } = choice.sound;
    const lead = Math.min(45, copy.frames - (outFrame - inFrame));
    const count = outFrame - inFrame + lead;
    const start = copy.frames - count;
    const tmp = jobScratch(p);
    try {
      const trial = input.side === "trial";
      const track = join(tmp.path, "trial.m4a"),
        dest = join(tmp.path, "ending.mp4");
      if (trial)
        await trackEncoder(p, tmp.path)(
          { edl: choice.trial, musicId },
          track,
          signal,
        );
      // Same approved picture on both sides, including any titles, grade
      // and dissolves. Never decode the unseen camera frames into this file.
      await ff(
        [
          "-xerror",
          "-threads",
          "1",
          "-i",
          copy.file,
          ...(trial ? ["-i", track] : []),
          "-map",
          "0:v:0",
          "-map",
          trial ? "1:a:0" : "0:a:0",
          "-vf",
          "trim=start_frame=" +
            start +
            ":end_frame=" +
            copy.frames +
            ",setpts=PTS-STARTPTS,scale=w='min(960,iw)':h='min(540,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2,setsar=1",
          "-af",
          "atrim=start_sample=" +
            start * 1600 +
            ":end_sample=" +
            copy.frames * 1600 +
            ",asetpts=PTS-STARTPTS",
          "-r",
          "30",
          "-fps_mode",
          "cfr",
          "-c:v",
          "libx264",
          "-threads",
          "2",
          "-preset",
          "veryfast",
          "-crf",
          "20",
          "-bf",
          "0",
          "-pix_fmt",
          "yuv420p",
          "-c:a",
          "aac",
          "-b:a",
          "192k",
          ...privateTags,
          "-movie_timescale",
          "48000",
          "-movflags",
          "+faststart",
          dest,
        ],
        signal,
      );
      const test = await probe(dest, signal, false, "mov");
      if (
        test.fps !== 30 ||
        !viewingTags(test) ||
        test.video?.codec_name !== "h264" ||
        Number(test.video.nb_frames) !== count ||
        test.audio?.codec_name !== "aac" ||
        test.audio?.time_base !== "1/48000" ||
        test.audio.duration_ts !== count * 1600 ||
        (await stat(dest)).size > 16 * 1024 * 1024
      )
        throw Error();
      const bytes = await readFile(dest, { signal });
      check();
      return new Response(new Uint8Array(bytes), {
        headers: {
          ...headers,
          "Content-Type": "video/mp4",
          "X-Heirloom-Lead": String(lead),
          ...(trial && { "X-Heirloom-Listen": choice.token }),
        },
      });
    } finally {
      tmp.release();
    }
  } catch {
    return fail(409);
  } finally {
    busy--;
  }
}
