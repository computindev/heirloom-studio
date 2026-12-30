import { Effect, Stream } from "effect";
import { ChildProcess, ChildProcessSpawner } from "effect/process";
import { NodeServices } from "@effect/platform-node";
export function execute(bin: string, args: string[], signal?: AbortSignal) {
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
        ...[proc.stdout, proc.stderr].map((stream) =>
          Stream.runFold(
            stream,
            () => "",
            (s, buf) => (s + Buffer.from(buf).toString()).slice(-262144),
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
export const ff = (args: string[], signal?: AbortSignal) =>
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
      ...args,
    ],
    signal,
  );
export async function probe(file: string, signal?: AbortSignal) {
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
      file,
    ],
    signal,
  );
  type Track = {
    codec_type: string;
    codec_name: string;
    channels?: number;
    sample_rate?: string;
    pix_fmt?: string;
    width: number;
    height: number;
    nb_frames: string;
    duration: string;
    avg_frame_rate: string;
    color_transfer: string;
    start_time: string;
    disposition?: { attached_pic: number };
  };
  const data = JSON.parse(out) as {
    streams: Track[];
    format: { duration: string };
  };
  const video = data.streams.find(
    (s) => s.codec_type === "video" && !s.disposition?.attached_pic,
  );
  const audio = data.streams.find((s) => s.codec_type === "audio");
  const [num, den] = video?.avg_frame_rate.split("/").map(Number) ?? [0, 1];
  return {
    seconds: Number(video?.duration ?? audio?.duration ?? data.format.duration),
    video,
    audio,
    fps: den ? num / den : 0,
  };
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
