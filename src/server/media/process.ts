// Preserve FFprobe's stream index through selection, offset calculation and mapping.
export function chooseAudio(
  streams: Track[],
  order: "default" | "legacy" = "default",
) {
  const supported = streams.filter(
    (s) =>
      s.codec_type === "audio" &&
      s.codec_name &&
      s.codec_name !== "unknown" &&
      s.codec_tag_string?.toLowerCase() !== "apac",
  );
  const primary = supported.find((s) => s.disposition?.default);
  const aac = supported.find((s) => s.codec_name === "aac");
  if (order === "legacy") return aac ?? primary ?? supported[0];
  const primaryAac = supported.find(
    (s) => s.disposition?.default && s.codec_name === "aac",
  );
  return primaryAac ?? primary ?? aac ?? supported[0];
}

export type Track = {
  tags?: Record<string, string>;
  codec_type: string;
  index: number;
  codec_tag_string?: string;
  color_primaries?: string;
  color_space?: string;
  side_data_list?: { rotation?: number }[];
  codec_name: string;
  channels?: number;
  sample_rate?: string;
  pix_fmt?: string;
  width: number;
  height: number;
  sample_aspect_ratio?: string;
  nb_frames: string;
  duration: string;
  duration_ts?: number;
  time_base?: string;
  start_pts?: number;
  avg_frame_rate: string;
  color_transfer: string;
  start_time: string;
  disposition?: { attached_pic: number; default?: number };
};
import { Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { NodeServices } from "@effect/platform-node";
// FFmpeg writes newline-delimited records to -progress. A stream chunk may
// end halfway through a line. Only emit new, whole, bounded frame counts.
export function frameProgress(total: number, notify: (frame: number) => void) {
  let rest = "",
    previous = 0;
  return (text: string) => {
    const lines = (rest + text).split(/\r?\n/);
    rest = lines.pop()!.slice(-128);
    for (const line of lines) {
      const match = /^frame=\s*(\d+)$/.exec(line);
      if (!match) continue;
      const frame = Number(match[1]);
      if (frame > previous && frame <= total) {
        previous = frame;
        notify(frame);
      }
    }
  };
}
export function execute(
  bin: string,
  args: string[],
  signal?: AbortSignal,
  options?: {
    onOutput?: (chunk: string) => void;
    classifyFailure?: (stdout: string) => Error | undefined;
  },
) {
  signal?.throwIfAborted();
  const operation = Effect.gen(function* () {
    const spawner = yield* ChildProcessSpawner.ChildProcessSpawner;
    const proc = yield* spawner.spawn(
      ChildProcess.make(bin, args, {
        forceKillAfter: "2 seconds",
        stdin: "ignore",
      }),
    );
    const [code, out, err] = yield* Effect.all(
      [
        proc.exitCode,
        ...[proc.stdout, proc.stderr].map((stream, index) =>
          Stream.runFold(
            stream,
            () => "",
            (s, buf) => {
              const text = Buffer.from(buf).toString();
              if (!index) options?.onOutput?.(text);
              return (s + text).slice(-262144);
            },
          ),
        ),
      ] as const,
      { concurrency: "unbounded" },
    );
    if (code !== 0) {
      if (
        /no space left on device|disk quota exceeded|read-only file system|permission denied/i.test(
          err!,
        )
      )
        return yield* Effect.fail(
          Object.assign(new Error("Error de almacenamiento."), {
            code: "MEDIA_STORAGE",
          }),
        );
      return yield* Effect.fail(
        options?.classifyFailure?.(out!) ??
          new Error("Error de procesamiento multimedia."),
      );
    }
    return { out: out!, err: err! };
  });
  return Effect.runPromise(
    Effect.scoped(operation).pipe(
      Effect.timeout("15 minutes"),
      Effect.provide(NodeServices.layer),
    ),
    { signal },
  );
}
export const ff = (
  args: string[],
  signal?: AbortSignal,
  onOutput?: (chunk: string) => void,
) =>
  execute(
    process.env.FFMPEG_PATH || "ffmpeg",
    [
      "-y",
      "-nostdin",
      "-hide_banner",
      "-nostats",
      "-filter_threads",
      "2",
      "-filter_complex_threads",
      "2",
      ...(onOutput ? ["-progress", "pipe:1"] : []),
      ...args,
    ],
    signal,
    { onOutput },
  );
export async function probe(
  file: string,
  signal?: AbortSignal,
  photo = false,
  formats?: string,
) {
  const { out } = await execute(
    process.env.FFPROBE_PATH || "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-print_format",
      "json",
      "-show_format",
      "-show_streams",
      // Count chapters without collecting their titles. A long chapter
      // list can otherwise displace the stream JSON in the bounded output.
      "-show_entries",
      "chapter=id",
      ...(formats ? ["-format_whitelist", formats] : []),
      ...(photo
        ? [
            "-read_intervals",
            "%+#1",
            "-show_entries",
            "frame_side_data=rotation",
          ]
        : []),
      file,
    ],
    signal,
  );
  const data = JSON.parse(out) as {
    streams: Track[];
    frames?: Pick<Track, "side_data_list">[];
    chapters?: unknown[];
    format: { duration: string; tags?: Record<string, string> };
  };
  const video = data.streams.find(
    (s) => s.codec_type === "video" && !s.disposition?.attached_pic,
  );
  // JPEG EXIF orientation lives on the decoded frame. FFmpeg applies it
  // before scaling, so framing needs the same rotation as the decoder.
  if (video && photo && !video.side_data_list?.some((x) => x.rotation != null))
    video.side_data_list = data.frames?.[0]?.side_data_list;
  const audio = chooseAudio(data.streams);
  const [num, den] = video?.avg_frame_rate.split("/").map(Number) ?? [0, 1];
  return {
    tags: data.format.tags,
    chapterCount: data.chapters?.length ?? 0,
    hasAudioStream: data.streams.some((s) => s.codec_type === "audio"),
    seconds: Number(video?.duration ?? audio?.duration ?? data.format.duration),
    containerSeconds: Number(data.format.duration),
    streams: data.streams,
    video,
    audio,
    fps: den ? num / den : 0,
  };
}

// Opus pre-skip has already been applied to the PCM coming out of FFmpeg.
// In some demuxers stream.start_time is the timestamp of a packet that
// includes that pre-skip. Use the first presented frame on this track only.
export async function opusStart(
  file: string,
  index: number,
  signal?: AbortSignal,
) {
  const { out } = await execute(
    process.env.FFPROBE_PATH || "ffprobe",
    [
      "-v",
      "error",
      "-protocol_whitelist",
      "file,pipe",
      "-select_streams",
      String(index),
      "-read_intervals",
      "%+#8",
      "-show_frames",
      "-show_entries",
      "frame=pts_time,best_effort_timestamp_time",
      "-of",
      "json",
      file,
    ],
    signal,
  );
  const first = JSON.parse(out).frames?.[0];
  const start = Number(first?.best_effort_timestamp_time ?? first?.pts_time);
  if (!Number.isFinite(start))
    throw Error("No se pudo verificar el inicio del audio.");
  return start;
}

export function isStorageFailure(e: unknown) {
  return (
    e instanceof Error &&
    "code" in e &&
    [
      "MEDIA_STORAGE",
      "ENOSPC",
      "EACCES",
      "EROFS",
      "EDQUOT",
      "EIO",
      "EMFILE",
      "ENFILE",
      "EPERM",
    ].includes(String(e.code))
  );
}
