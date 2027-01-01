import { ff, frameProgress, probe, type Track } from "../server/media/process";
import { privateTags } from "../server/media/metadata";

const frame = 1 / 30;
const near = (a: number, b: number) => Math.abs(a - b) <= frame + 0.000001;

function display(track: Track) {
  const rotation =
    track.side_data_list?.find((s) => s.rotation != null)?.rotation ?? 0;
  const [a, b] = (track.sample_aspect_ratio ?? "1:1").split(":").map(Number);
  const ratio = a > 0 && b > 0 ? a / b : 1;
  const aspect = (track.width / track.height) * ratio;
  return Math.abs(rotation % 180) === 90
    ? { width: track.height, height: track.width, aspect: 1 / aspect }
    : { width: track.width, height: track.height, aspect };
}

// MP4's default movie clock rounds edit lists to whole milliseconds.
// Preserve an existing sub-millisecond AAC endpoint when copying its packets.
export function audioEditClock(track: Track) {
  return track.time_base === "1/48000" && (track.duration_ts ?? 0) % 48 !== 0
    ? ["-movie_timescale", "48000"]
    : [];
}

async function audioHash(file: string, index: number, signal: AbortSignal) {
  const { out } = await ff(
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      file,
      "-map",
      `0:${index}`,
      "-c:a",
      "copy",
      "-f",
      "hash",
      "-hash",
      "sha256",
      "-",
    ],
    signal,
  );
  const hash = out.trim();
  if (!/^SHA256=[a-f0-9]{64}$/.test(hash)) throw Error();
  return hash;
}

export async function lightCopy(
  source: string,
  dest: string,
  frames: number,
  signal: AbortSignal,
  notify?: (frame: number) => void,
) {
  const original = await probe(source, signal);
  const { video, audio } = original;
  if (!video || audio?.codec_name !== "aac" || original.fps !== 30)
    throw Error();

  // Fit landscape into 1280×720 and portrait into 720×1280. Scale uses
  // display orientation after FFmpeg autorotates, retaining display aspect.
  const scale =
    "scale='min(iw,if(gte(dar,1),1280,720))':'min(ih,if(gte(dar,1),720,1280))':force_original_aspect_ratio=decrease:force_divisible_by=2";
  await ff(
    [
      "-xerror",
      "-threads",
      "2",
      "-protocol_whitelist",
      "file,pipe",
      "-i",
      source,
      "-map",
      `0:${video.index}`,
      "-map",
      `0:${audio.index}`,
      ...privateTags,
      "-vf",
      scale,
      "-fps_mode",
      "passthrough",
      "-c:v",
      "libx264",
      "-threads",
      "2",
      "-preset",
      "veryfast",
      "-crf",
      "22",
      "-maxrate",
      "2500k",
      "-bufsize",
      "5000k",
      "-pix_fmt",
      "yuv420p",
      "-c:a",
      "copy",
      ...audioEditClock(audio),
      "-movflags",
      "+faststart",
      dest,
    ],
    signal,
    notify && frameProgress(frames, notify),
  );

  const delivery = await probe(dest, signal);
  const picture = delivery.video,
    track = delivery.audio;
  if (
    picture?.codec_name !== "h264" ||
    picture.pix_fmt !== "yuv420p" ||
    track?.codec_name !== "aac" ||
    delivery.fps !== 30 ||
    Math.max(picture.width, picture.height) > 1280 ||
    Math.min(picture.width, picture.height) > 720
  )
    throw Error();

  const inputDisplay = display(video),
    outputDisplay = display(picture);
  if (
    outputDisplay.width > inputDisplay.width ||
    outputDisplay.height > inputDisplay.height ||
    Math.abs(outputDisplay.aspect / inputDisplay.aspect - 1) > 0.01
  )
    throw Error();

  const start = (s: typeof picture) => Number(s.start_time);
  const duration = (s: typeof picture) => Number(s.duration);
  if (
    !near(start(picture), start(track)) ||
    !near(duration(picture), frames / 30) ||
    !near(duration(picture), duration(video)) ||
    !near(duration(track), duration(audio)) ||
    !near(start(picture) - start(track), start(video) - start(audio)) ||
    !near(start(picture) + duration(picture), start(track) + duration(track))
  )
    throw Error();

  // A complete decode checks delivered frames and detects bitstream errors.
  // The audio hash verifies the copied AAC packets independently of the mux.
  const { out } = await ff(
    [
      "-xerror",
      "-threads",
      "2",
      "-i",
      dest,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0",
      "-fps_mode",
      "passthrough",
      "-progress",
      "pipe:1",
      "-f",
      "null",
      "-",
    ],
    signal,
  );
  const decoded = Number([...out.matchAll(/^frame=\s*(\d+)$/gm)].at(-1)?.[1]);
  if (decoded !== Number(video.nb_frames) || !near(decoded / 30, frames / 30))
    throw Error();
  if (
    (await audioHash(source, audio.index, signal)) !==
    (await audioHash(dest, track.index, signal))
  )
    throw Error();
}
