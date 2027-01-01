import { crc32, deflateSync } from "node:zlib";
function chunk(name: string, body: Buffer) {
  const data = Buffer.concat([Buffer.from(name), body]);
  const bytes = Buffer.alloc(data.length + 8);
  bytes.writeUInt32BE(body.length, 0);
  data.copy(bytes, 4);
  bytes.writeUInt32BE(crc32(data), bytes.length - 4);
  return bytes;
}
// A corner grid. The bottom-left is orange, the top-left is red
// with configurable opacity. Generate the file locally without a codec.
export function colorGrid(orientation: number, opacity = 255, notes = 0) {
  const tiff = Buffer.from(
    "49492a0008000000010012010300010000000100000000000000",
    "hex",
  );
  tiff.writeUInt16LE(orientation, 18);
  const pixels = Buffer.alloc(60 * (90 * 4 + 1));
  for (let y = 0; y < 60; y++)
    for (let x = 0; x < 90; x++) {
      const dot = (90 * 4 + 1) * y + x * 4 + 1;
      const rgba =
        x < 30
          ? y < 20
            ? [255, 0, 0, opacity]
            : y >= 40
              ? [255, 165, 0, 255]
              : [30, 130, 255, 255]
          : [0, 255, 0, 255];
      pixels.set(rgba, dot);
    }
  return Buffer.concat([
    Buffer.from("89504e470d0a1a0a", "hex"),
    chunk("IHDR", Buffer.from("0000005a0000003c0806000000", "hex")),
    ...Array<Buffer>(notes).fill(chunk("tEXt", Buffer.from("Note\x00Album"))),
    chunk("eXIf", tiff),
    chunk("IDAT", deflateSync(pixels)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
