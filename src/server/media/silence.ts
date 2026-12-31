import { closeSync, existsSync, openSync, readSync } from "node:fs";

// Only a proven all-zero interval in our 48 kHz stereo PCM master is silent.
// A flat mono thumbnail can also mean quiet speech or opposite-phase channels.
const bytesPerFrame = 1600 * 2 * 2;
const zero = Buffer.alloc(64 * 1024);
export function digitalSilence(
  path: string,
  frames: number,
  from = 0,
  to = frames,
) {
  // A previous validated analysis can outlive the temporary WAV.
  if (!existsSync(path)) return false;
  const fd = openSync(path, "r");
  try {
    const buf = Buffer.allocUnsafe(zero.length);
    const size = readSync(fd, buf, 0, 4096, 0);
    if (
      size < 44 ||
      buf.toString("ascii", 0, 4) !== "RIFF" ||
      buf.toString("ascii", 8, 16) !== "WAVEfmt " ||
      buf.readUInt16LE(20) !== 1 ||
      buf.readUInt16LE(22) !== 2 ||
      buf.readUInt32LE(24) !== 48000 ||
      buf.readUInt16LE(34) !== 16
    )
      return false;
    // FFmpeg may include LIST/INFO between fmt and data.
    for (let i = 12; i + 8 <= size;) {
      const length = buf.readUInt32LE(i + 4);
      if (buf.toString("ascii", i, i + 4) === "data") {
        if (
          length !== frames * bytesPerFrame ||
          from < 0 ||
          from >= to ||
          to > frames
        )
          return false;
        const start = i + 8 + from * bytesPerFrame;
        const end = i + 8 + to * bytesPerFrame;
        for (let pos = start; pos < end; pos += buf.length) {
          const n = Math.min(buf.length, end - pos);
          if (
            readSync(fd, buf, 0, n, pos) !== n ||
            !buf.subarray(0, n).equals(zero.subarray(0, n))
          )
            return false;
        }
        return true;
      }
      i += 8 + length + (length % 2);
    }
    return false;
  } finally {
    closeSync(fd);
  }
}
