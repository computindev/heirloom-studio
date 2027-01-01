import { execFile } from "node:child_process";
import { promisify } from "node:util";

const exec = promisify(execFile);

// Each input is a project-validated, normalized local artifact. Seek to
// the preceding whole second first, then trim on the 30 fps / 48 kHz grid.
export async function renderPassage(
  audio: string,
  video: string | undefined,
  from: number,
  to: number,
  signal: AbortSignal,
  importedScoreEnd?: number,
) {
  // Imported MP3s can lack a precise seek index. Count score samples from
  // movie zero; the normalized recording proxy can seek by whole seconds.
  const seek = video ? Math.floor(from / 30) : 0;
  const first = from - seek * 30;
  const end = to - seek * 30;
  // Import rounds the track duration to the nearest 30 fps frame. Match
  // export at that endpoint only, preserving the count check for damage.
  const tail = !video && to === importedScoreEnd ? "apad=pad_len=800," : "";
  const input = (path: string, format: string) => [
    "-protocol_whitelist",
    "file",
    "-format_whitelist",
    format,
    "-threads",
    "1",
    "-ss",
    String(seek),
    "-i",
    path,
  ];
  const separateAudio = video && audio !== video;
  const { stdout, stderr } = await exec(
    process.env.FFMPEG_PATH || "ffmpeg",
    [
      "-nostdin",
      "-hide_banner",
      "-v",
      "error",
      "-xerror",
      "-abort_on",
      "empty_output_stream",
      "-nostats",
      "-stats_period",
      "120",
      "-progress",
      "pipe:2",
      "-filter_threads",
      "1",
      ...(video ? input(video, "mov") : []),
      ...(!video || separateAudio
        ? input(audio, audio.endsWith(".mp3") ? "mp3" : "wav")
        : []),
      ...(video
        ? [
            "-map",
            "0:v:0",
            "-vf",
            `trim=start=${first / 30}:end=${end / 30},setpts=PTS-STARTPTS`,
            "-c:v",
            "libx264",
            "-threads",
            "1",
            "-preset",
            "veryfast",
            "-crf",
            "21",
            "-bf",
            "0",
            "-maxrate",
            "1500k",
            "-bufsize",
            "3000k",
          ]
        : []),
      "-map",
      separateAudio ? "1:a:0" : "0:a:0",
      "-af",
      `aresample=48000,${tail}atrim=start_sample=${first * 1600}:end_sample=${end * 1600},asetpts=PTS-STARTPTS`,
      "-stats_enc_pre:a",
      "pipe:2",
      "-stats_enc_pre_fmt:a",
      "samples={sn}+{samp}",
      "-c:a",
      "aac",
      "-b:a",
      "160k",
      "-map_metadata",
      "-1",
      "-map_chapters",
      "-1",
      "-movflags",
      "+frag_keyframe+delay_moov+default_base_moof",
      "-f",
      "mp4",
      "pipe:1",
    ],
    {
      encoding: "buffer",
      signal,
      timeout: 90_000,
      maxBuffer: 48 * 1024 * 1024,
      killSignal: "SIGKILL",
    },
  );
  if (!stdout.length || !completePassage(stderr.toString(), to - from, !!video))
    throw Error("No se pudo preparar el fragmento.");
  return stdout;
}

// FFmpeg 6 can report frame=0 immediately, even with a long stats period.
// Only the completed progress record can confirm the final picture count.
// The last audio encoder input counts PCM samples before AAC adds padding.
export function completePassage(stats: string, frames: number, video: boolean) {
  const audioCount = /^samples=(\d+)\+(\d+)\r?$/m.exec(
    stats.slice(stats.lastIndexOf("samples=")),
  );
  if (
    !audioCount ||
    Number(audioCount[1]) + Number(audioCount[2]) !== frames * 1600
  )
    return false;

  const final = stats.split(/^progress=continue\r?$/m).at(-1)!;
  if (!/^progress=end\r?$/m.test(final)) return false;
  return (
    !video || Number(/^frame=[ \t]*(\d+)\r?$/m.exec(final)?.[1]) === frames
  );
}
