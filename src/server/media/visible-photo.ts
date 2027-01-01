import { open } from "node:fs/promises";
import { crc32 } from "node:zlib";
import type { Track } from "./process";

// FFmpeg reads the orientation of camera JPEGs. PNG's eXIf chunk is
// independent of its pixels and FFmpeg versions differ in their treatment.
const upright = [
  "",
  "",
  "hflip",
  "hflip,vflip",
  "vflip",
  "transpose=cclock_flip",
  "transpose=clock",
  "transpose=clock_flip",
  "transpose=cclock",
];
function tiffOrientation(data: Buffer) {
  const order = data.toString("latin1", 0, 2);
  if (data.length < 8 || (order !== "II" && order !== "MM")) return 1;
  const read = (i: number) =>
    order === "II" ? data.readUInt16LE(i) : data.readUInt16BE(i);
  if (read(2) !== 42) return 1;
  const offset = order === "II" ? data.readUInt32LE(4) : data.readUInt32BE(4);
  if (offset < 8 || offset + 2 > data.length) return 1;
  const count = read(offset);
  if (offset + 2 + count * 12 > data.length) return 1;
  for (let i = offset + 2; i < offset + 2 + count * 12; i += 12) {
    if (read(i) !== 0x112) continue;
    const length =
      order === "II" ? data.readUInt32LE(i + 4) : data.readUInt32BE(i + 4);
    const value = read(i + 8);
    return read(i + 2) === 3 && length === 1 && value >= 1 && value <= 8
      ? value
      : 1;
  }
  return 1;
}

// Only IFD0 of the first eXIf block can orient the primary image.
// Walk chunk offsets, never allocate for a claimed pixel payload or read
// large ancillary chunks. Browser decoders establish geometry before IDAT.
async function pngOrientation(path: string, signal: AbortSignal) {
  const file = await open(path, "r");
  try {
    const header = Buffer.alloc(8);
    let offset = 8;
    for (let i = 0; i < 512; i++) {
      signal.throwIfAborted();
      if ((await file.read(header, 0, 8, offset)).bytesRead !== 8) return 1;
      const size = header.readUInt32BE(0),
        tag = header.toString("latin1", 4);
      if (tag === "IDAT" || tag === "IEND") return 1;
      if (tag === "eXIf") {
        if (size > 1024 * 1024)
          throw Error("No se puede comprobar la orientación de esta foto.");
        const data = Buffer.alloc(size + 4);
        if (
          (await file.read(data, 0, data.length, offset + 8)).bytesRead !==
          data.length
        )
          return 1;
        const tiff = data.subarray(0, size);
        if (crc32(tiff, crc32(header.subarray(4))) !== data.readUInt32BE(size))
          return 1;
        return tiffOrientation(tiff);
      }
      offset += size + 12;
    }
    throw Error("No se puede comprobar la orientación de esta foto.");
  } finally {
    await file.close();
  }
}

export async function visiblePhoto(
  path: string,
  video: Track,
  signal: AbortSignal,
) {
  const png = video.codec_name === "png";
  const orientation = png ? await pngOrientation(path, signal) : 1;
  // Composite straight alpha over the same black used by the photograph
  // player. Do this before resizing or removing alpha, including samples.
  const alpha = /^(rgba|bgra|argb|abgr|yuva|gbrap|ya|pal8)/.test(
    video.pix_fmt ?? "",
  );
  const filter = [
    upright[orientation],
    alpha ? "format=gbrap,premultiply=inplace=1,format=rgb24" : "",
  ]
    .filter(Boolean)
    .join(",");
  return {
    input: png ? ["-noautorotate"] : [],
    prefix: filter ? filter + "," : "",
    turned: png ? orientation >= 5 : undefined,
  };
}
