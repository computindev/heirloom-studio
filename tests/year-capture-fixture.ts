// Synthetic JPEG APP1 with a single EXIF subdirectory, never real media.
export function cameraJpeg(
  timestamp: string,
  tag = 0x9003,
  image = Buffer.from([0xff, 0xd8, 0xff, 0xd9]),
  little = true,
) {
  const tiff = Buffer.alloc(64);
  const u16 = (n: number, i: number) =>
    little ? tiff.writeUInt16LE(n, i) : tiff.writeUInt16BE(n, i);
  const u32 = (n: number, i: number) =>
    little ? tiff.writeUInt32LE(n, i) : tiff.writeUInt32BE(n, i);
  tiff.write(little ? "II" : "MM", 0);
  u16(42, 2);
  u32(8, 4);
  u16(1, 8);
  u16(0x8769, 10);
  u16(4, 12);
  u32(1, 14);
  u32(26, 18);
  u16(1, 26);
  u16(tag, 28);
  u16(2, 30);
  u32(20, 32);
  u32(44, 36);
  tiff.write(timestamp, 44, 19, "latin1");
  const app = Buffer.from([0xff, 0xe1, 0, 0]);
  app.writeUInt16BE(tiff.length + 8, 2);
  return Buffer.concat([
    image.subarray(0, 2),
    app,
    Buffer.from("Exif\0\0"),
    tiff,
    image.subarray(2),
  ]);
}
