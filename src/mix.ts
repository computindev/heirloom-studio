// dB of attenuation on the music bed only while the original track is audible.
export const attenuation = (db = 14) => 10 ** (-db / 20);

import type { Piece } from "./arrange";
export const downFrames = 10,
  upFrames = 18;
export function musicPauses(cuts: readonly Piece[]) {
  const windows: { start: number; end: number }[] = [];
  let start = 0;
  for (const cut of cuts) {
    const end = start + cut.outFrame - cut.inFrame;
    if (cut.muteMusic) {
      const prev = windows.at(-1);
      if (prev?.end === start) prev.end = end;
      else windows.push({ start, end });
    }
    start = end;
  }
  return windows;
}
export function bedVolume(
  windows: ReturnType<typeof musicPauses>,
  frame: number,
) {
  let distance = 1;
  for (const w of windows) {
    distance = Math.min(
      distance,
      Math.max(0, (w.start - frame) / downFrames, (frame - w.end) / upFrames),
    );
  }
  return 0.5 - 0.5 * Math.cos(Math.PI * distance);
}
