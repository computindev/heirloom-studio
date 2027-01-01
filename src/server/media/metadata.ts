// FFmpeg maps global tags, per-stream tags and chapters independently.
// Scope these options to each output, including stream-copy remuxes.
export const privateTags = [
  "-map_metadata",
  "-1",
  "-map_metadata:s",
  "-1",
  "-map_chapters",
  "-1",
] as const;

type Tags = Record<string, string>;

// Allow only technical defaults written by the MP4 muxer. A custom
// handler_name can itself contain a person's name or a camera serial.
export function viewingTags(movie: {
  tags?: Tags;
  chapterCount: number;
  streams: readonly { tags?: Tags; codec_type: string }[];
}) {
  const known = (tags: Tags | undefined, allowed: Record<string, RegExp>) =>
    Object.entries(tags ?? {}).every(
      ([key, value]) => Object.hasOwn(allowed, key) && allowed[key].test(value),
    );
  return (
    movie.chapterCount === 0 &&
    movie.streams.length === 2 &&
    movie.streams.filter((s) => s.codec_type === "video").length === 1 &&
    movie.streams.filter((s) => s.codec_type === "audio").length === 1 &&
    known(movie.tags, {
      major_brand: /^(?:isom|mp4[12])$/,
      minor_version: /^\d{1,5}$/,
      compatible_brands: /^(?:isom|iso[2-9]|mp4[12]|avc1)+$/,
      encoder: /^Lavf\d+\.\d+\.\d+$/,
    }) &&
    movie.streams.every((s) =>
      known(s.tags, {
        language: /^und$/,
        handler_name: /^(?:Video|Sound)Handler$/,
        vendor_id: /^(?:\[0\]){4}$/,
        encoder: /^Lavc\d+\.\d+\.\d+ (?:libx264|aac|h264_videotoolbox)$/,
      }),
    )
  );
}
