import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pictureWindow } from "../../picture-window";
import { sha256, unchangedFile } from "../archive/files";
import { projectId } from "../archive/format";
import { artifact, inside } from "../jobs/db";
import { preparedDelivery } from "../media/delivery";
import { editingDigest, editingFiles, masterId } from "../media/editing-files";
import { privateTags, viewingTags } from "../media/metadata";
import { ff, probe } from "../media/process";
import { colorLook } from "../render/finish";
import { local } from "./local.server";
import type { PictureAuditionInput } from "./picture-audition";
import { currentCopy } from "./screening-copy.server";

const noStore = { "Cache-Control": "private, no-store" };
const unavailable = (status: number) =>
  new Response(null, { status, headers: noStore });
const maxBytes = 12 * 1024 * 1024;
let preparing = false;

async function comparison(
  movie: string,
  camera: string,
  window: NonNullable<ReturnType<typeof pictureWindow>>,
  finish: ReturnType<typeof colorLook>,
  movieFrames: number,
  signal: AbortSignal,
) {
  const { from, to, start, end, source } = window;
  const [published, original] = await Promise.all([
    probe(movie, signal, false, "mov"),
    probe(camera, signal, false, "mov"),
  ]);
  const video = published.video,
    audio = published.audio;
  if (
    !video ||
    !audio ||
    !viewingTags(published) ||
    video.codec_name !== "h264" ||
    audio.codec_name !== "aac" ||
    audio.sample_rate !== "48000" ||
    published.fps !== 30 ||
    video.start_pts !== 0 ||
    Number(video.nb_frames) !== movieFrames ||
    !original.video ||
    original.video.start_pts !== 0 ||
    original.fps !== 30 ||
    !(Number(original.video.nb_frames) >= source + end - start)
  )
    throw Error();
  const { width, height } = video;
  const factor = Math.min(
    1,
    (width >= height ? 960 : 540) / width,
    (width >= height ? 540 : 960) / height,
  );
  const w = 2 * Math.floor((width * factor) / 2),
    h = 2 * Math.floor((height * factor) / 2);
  const fit = `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2,setsar=1,format=yuv420p`;
  // Seek to an integer second with preroll. Both trim offsets stay on exact
  // frame and sample clocks, including when an AAC packet straddles a cut.
  const filmSeek = Math.max(0, Math.floor(from / 30) - 1);
  const cameraSeek = Math.max(0, Math.floor(source / 30) - 1);
  const input = (file: string, seconds: number) => [
    "-protocol_whitelist",
    "file",
    "-format_whitelist",
    "mov",
    "-ss",
    String(seconds),
    "-threads",
    "2",
    "-i",
    file,
  ];
  const trim = (a: number, b: number) =>
    `trim=start_frame=${a}:end_frame=${b},settb=1/30,setpts=N`;
  // Leave titles, credits and transitions as printed on the published pane.
  // Only the global color look is reproducible on the replacement camera.
  // Assemble three contiguous runs on the right. Each camera frame is
  // consumed once, independent of FFmpeg's overlay EOF/framesync behavior.
  const before = start > from,
    after = end < to;
  const branches = [
    "[left]",
    ...(before ? ["[head]"] : []),
    ...(after ? ["[tail]"] : []),
  ];
  const segments = [
    ...(before ? ["[before]"] : []),
    "[camera]",
    ...(after ? ["[after]"] : []),
  ];
  const graph = [
    `[0:${video.index}]${trim(from - filmSeek * 30, to - filmSeek * 30)},${fit},split=${branches.length}${branches.join("")}`,
    `[1:${original.video.index}]${trim(source - cameraSeek * 30, source - cameraSeek * 30 + end - start)},${[...finish, fit].join(",")}[camera]`,
    ...(before ? [`[head]${trim(0, start - from)}[before]`] : []),
    ...(after ? [`[tail]${trim(end - from, to - from)}[after]`] : []),
    `${segments.join("")}concat=n=${segments.length}:v=1:a=0,settb=1/30,setpts=N[right]`,
    "[left][right]hstack=inputs=2:shortest=1,settb=1/30,setpts=N[out]",
    `[0:${audio.index}]aresample=48000:first_pts=0,atrim=start_sample=${(from - filmSeek * 30) * 1600}:end_sample=${(to - filmSeek * 30) * 1600},asetpts=N/SR/TB[mix]`,
  ];
  const dir = await mkdtemp(join(tmpdir(), "heirloom-picture-"));
  const dest = join(dir, "comparison.mp4");
  try {
    await ff(
      [
        "-xerror",
        ...input(movie, filmSeek),
        ...input(camera, cameraSeek),
        "-filter_complex",
        graph.join(";"),
        "-map",
        "[out]",
        "-map",
        "[mix]",
        ...privateTags,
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
        "19",
        "-maxrate",
        "4500k",
        "-bufsize",
        "9000k",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-movie_timescale",
        "48000",
        "-movflags",
        "+faststart",
        "-fs",
        String(maxBytes),
        dest,
      ],
      signal,
    );
    const result = await probe(dest, signal, false, "mov");
    if (
      !viewingTags(result) ||
      result.video?.codec_name !== "h264" ||
      result.video.width !== w * 2 ||
      result.video.height !== h ||
      result.video.start_pts !== 0 ||
      Number(result.video.nb_frames) !== to - from ||
      result.fps !== 30 ||
      Math.abs(Number(result.video.duration) - (to - from) / 30) > 0.000001 ||
      result.audio?.codec_name !== "aac" ||
      result.audio.start_pts !== 0 ||
      result.audio.sample_rate !== "48000" ||
      result.audio.time_base !== "1/48000" ||
      result.audio.duration_ts !== (to - from) * 1600 ||
      (await stat(dest)).size >= maxBytes
    )
      throw Error();
    return await readFile(dest, { signal });
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function pictureAudition(
  req: Request,
  data: PictureAuditionInput,
): Promise<Response> {
  try {
    local(req);
  } catch {
    return unavailable(403);
  }
  if (req.method !== "POST") return unavailable(405);
  if (preparing) return unavailable(429);
  preparing = true;
  // A failure preparing this optional preview need not invalidate a
  // response from the family. Only invalidate it for a lost edition.
  let failure = 503;
  try {
    const signal = AbortSignal.any([req.signal, AbortSignal.timeout(120000)]);
    signal.throwIfAborted();
    if (
      !data ||
      Object.keys(data).length !== 6 ||
      !["projectId", "movieId", "revision", "runId", "sha256", "index"].every(
        (k) => Object.hasOwn(data, k),
      ) ||
      typeof data.projectId !== "string" ||
      typeof data.sha256 !== "string" ||
      !/^[a-f0-9]{64}$/.test(data.sha256) ||
      !Number.isSafeInteger(data.index) ||
      data.index < 0
    )
      return unavailable(400);
    projectId(data.projectId);
    failure = 409;
    const copy = currentCopy(data.projectId);
    if (
      data.movieId !== copy.movieId ||
      data.runId !== copy.runId ||
      data.revision !== copy.revision
    )
      return unavailable(409);
    const p = copy.project,
      window = pictureWindow(p, data.index);
    if (!window || window.to - window.from > 450) return unavailable(409);
    const clip = p.catalog!.clips.find((c) => c.clipId === window.clipId)!;
    const receipt = p.editingDigests?.[clip.clipId];
    const viewing = preparedDelivery(copy.file, copy.masterSha256);
    if (!receipt || copy.editionDigests?.[clip.clipId] !== receipt)
      return unavailable(422);
    if (!viewing) return unavailable(412);
    const movie = viewing();
    if (
      data.sha256 !==
      (movie === copy.file ? copy.masterSha256 : await sha256(movie, signal))
    )
      return unavailable(409);
    failure = 422;
    const path = (name: string) => inside(artifact(p, ""), artifact(p, name));
    const checks = [];
    const sums = new Map<string, string>();
    for (const name of editingFiles(clip)) {
      const file = path(name);
      checks.push(unchangedFile(file));
      sums.set(name, await sha256(file, signal));
    }
    if (editingDigest(clip, (id) => sums.get(id)!) !== receipt)
      return unavailable(422);
    checks.forEach((check) => check());
    failure = 503;
    const bytes = await comparison(
      movie,
      path(masterId(clip)),
      window,
      colorLook(p.finish?.color),
      copy.frames,
      signal,
    );
    failure = 409;
    const latest = currentCopy(data.projectId);
    if (latest.snapshot !== copy.snapshot) return unavailable(409);
    viewing();
    failure = 422;
    if (
      latest.editionDigests?.[clip.clipId] !== receipt ||
      latest.project.editingDigests?.[clip.clipId] !== receipt
    )
      return unavailable(422);
    checks.forEach((check) => check());
    signal.throwIfAborted();
    return new Response(new Uint8Array(bytes), {
      headers: {
        ...noStore,
        "Content-Type": "video/mp4",
        "X-Heirloom-From": String(window.from),
        "X-Heirloom-To": String(window.to),
      },
    });
  } catch {
    return unavailable(failure);
  } finally {
    preparing = false;
  }
}
