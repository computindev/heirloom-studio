import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { recordingBreakFrames as gap } from "../../library-finder-contract";
import { completePassage } from "./passage";
import { ff, probe } from "./process";
import { privateTags, viewingTags } from "./metadata";

type Span = { picture: string; sound: string; from: number; to: number };

export const maxPairBytes = 32 * 1024 * 1024;

// Keep audio and picture on their own integer clocks. A/V concat pads the
// shorter stream and would risk introducing a sample at a boundary.
export async function renderRecordings(
  parts: readonly [Span, Span],
  folder: string,
  portrait: boolean,
  signal: AbortSignal,
) {
  const w = portrait ? 720 : 1280,
    h = portrait ? 1280 : 720;
  const graph: string[] = [];
  const args: string[] = [];
  let frames = gap;
  const input = (file: string, type: string, offset: number) => {
    args.push(
      "-protocol_whitelist",
      "file",
      "-format_whitelist",
      type,
      "-threads",
      "1",
      "-ss",
      String(offset),
      "-i",
      file,
    );
  };
  for (const [i, piece] of parts.entries()) {
    const seek = Math.floor(piece.from / 30);
    const start = piece.from - seek * 30,
      end = piece.to - seek * 30;
    frames += end - start;
    input(piece.picture, "mov", seek);
    input(piece.sound, "wav", seek);
    graph.push(
      `[${2 * i}:v:0]trim=start_frame=${start}:end_frame=${end},setpts=PTS-STARTPTS,` +
        `scale=${w}:${h}:force_original_aspect_ratio=decrease:force_divisible_by=2,` +
        `pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:color=0x141617,setsar=1,format=yuv420p[v${i}]`,
      `[${2 * i + 1}:a:0]aresample=48000,atrim=start_sample=${start * 1600}:end_sample=${end * 1600},` +
        `asetpts=PTS-STARTPTS,aformat=channel_layouts=stereo[a${i}]`,
    );
  }
  graph.push(
    `color=c=0x14211F:s=${w}x${h}:r=30,trim=end_frame=${gap},` +
      "drawtext=font=Serif:text='Otro año':fontsize=96:fontcolor=0xFAF7F0:x=(w-text_w)/2:y=h/2-text_h-14," +
      `drawtext=font=Sans:text='Otra grabación':fontsize=${portrait ? 65 : 74}:fontcolor=0xEDCEAD:x=(w-text_w)/2:y=h/2+23[card]`,
    `anullsrc=r=48000:cl=stereo,atrim=end_sample=${gap * 1600}[pause]`,
    "[v0][card][v1]concat=n=3:v=1:a=0,settb=1/30,setpts=N[v]",
    "[a0][pause][a1]concat=n=3:v=0:a=1,asettb=1/48000,asetpts=N[a]",
  );
  const path = join(folder, "dos-grabaciones.mp4");
  const { out } = await ff(
    [
      "-loglevel",
      "error",
      "-xerror",
      "-abort_on",
      "empty_output_stream",
      "-stats_period",
      "120",
      "-progress",
      "pipe:1",
      ...args,
      "-filter_complex",
      graph.join(";"),
      "-map",
      "[v]",
      "-map",
      "[a]",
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
      "3000k",
      "-bufsize",
      "5000k",
      "-bf",
      "0",
      "-stats_enc_pre:a",
      "pipe:1",
      "-stats_enc_pre_fmt:a",
      "samples={sn}+{samp}",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      ...privateTags,
      "-movie_timescale",
      "48000",
      "-movflags",
      "+faststart",
      path,
    ],
    signal,
  );
  if (
    !completePassage(out, frames, true) ||
    (await stat(path)).size > maxPairBytes
  )
    throw Error();
  const check = await probe(path, signal);
  if (
    !viewingTags(check) ||
    check.fps !== 30 ||
    Number(check.video?.nb_frames) !== frames ||
    check.video?.width !== w ||
    check.video?.height !== h ||
    check.video?.codec_name !== "h264" ||
    check.audio?.codec_name !== "aac" ||
    check.audio.channels !== 2 ||
    check.audio.time_base !== "1/48000" ||
    check.audio.duration_ts !== frames * 1600
  )
    throw Error();
  return readFile(path, { signal });
}
