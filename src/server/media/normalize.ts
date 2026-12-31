import { ff, isStorageFailure, type Track } from "./process";

export function colorFilter(video: Track) {
  if (!["arib-std-b67", "smpte2084"].includes(video.color_transfer)) return "";
  if (video.color_primaries !== "bt2020" || video.color_space !== "bt2020nc")
    throw Error(
      "HDR sin conversión SDR · faltan primarias o matriz BT.2020 compatibles.",
    );
  return "zscale=t=linear:npl=100,format=gbrpf32le,zscale=p=bt709,tonemap=tonemap=mobius:desat=2:peak=10,zscale=t=bt709:m=bt709:r=tv,format=yuv420p,";
}

export const cpu = [
  "-c:v",
  "libx264",
  "-preset",
  "veryfast",
  "-threads",
  "2",
  "-pix_fmt",
  "yuv420p",
];
export async function normalize(
  args: string[],
  outputs: string[],
  hdr: boolean,
  signal: AbortSignal,
) {
  const run = (codec: string[]) =>
    ff(
      [
        ...args,
        ...codec,
        ...(hdr
          ? [
              "-color_primaries",
              "bt709",
              "-colorspace",
              "bt709",
              "-color_trc",
              "bt709",
            ]
          : []),
        ...outputs,
      ],
      signal,
    );
  if (
    process.platform === "darwin" &&
    process.env.HEIRLOOM_VIDEOTOOLBOX === "true"
  ) {
    try {
      await run([
        "-c:v",
        "h264_videotoolbox",
        "-allow_sw",
        "0",
        "-b:v",
        "22M",
        "-pix_fmt",
        "yuv420p",
      ]);
      return "videotoolbox";
    } catch (e) {
      signal.throwIfAborted();
      if (isStorageFailure(e)) throw e;
    }
  }
  try {
    await run([...cpu, "-crf", "16"]);
  } catch (e) {
    if (!hdr || signal.aborted || isStorageFailure(e)) throw e;
    throw Error(
      "No se pudo convertir HDR a SDR. Comprueba zscale y tonemap en FFmpeg o importa una copia BT.709.",
    );
  }
  return "libx264";
}

// Preserve all of the foreground. For mixed orientations extend only the
// background, with a low-resolution blur instead of clipping faces at the edge.
export function framing(
  width: number,
  height: number,
  tone: string,
  extend: boolean,
) {
  const fit = `fps=30,scale=${width}:${height}:force_original_aspect_ratio=decrease:force_divisible_by=2:out_range=tv,${tone}format=yuv420p,setsar=1`;
  if (!extend) return fit + `,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2`;
  const w = width / 4,
    h = height / 4;
  return (
    fit +
    `,split[fg][src];[src]scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},gblur=sigma=16,eq=brightness=-0.15,scale=${width}:${height},setsar=1[bg];[bg][fg]overlay=(W-w)/2:(H-h)/2,setsar=1`
  );
}
