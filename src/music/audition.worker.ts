import { scoreFor } from "../scores";
import { performanceOf } from "./performance";

// The worker sees only a local mood and a frame count. It does not receive
// the catalog, project name, private notes or any original recording.
self.onmessage = ({
  data,
}: MessageEvent<{
  mood: string;
  frames: number;
  from: number;
  to: number;
}>) => {
  const mood = scoreFor(data.mood);
  if (!mood) throw Error("Selecciona una pista local.");
  const { header, blocks, bytes } = performanceOf(
    mood,
    data.frames,
    data.from,
    data.to,
  );
  const wav = new Uint8Array(bytes);
  wav.set(header);
  let index = header.length;
  for (const block of blocks()) {
    wav.set(block, index);
    index += block.length;
  }
  self.postMessage(wav.buffer, { transfer: [wav.buffer] });
};
