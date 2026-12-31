// dB of attenuation on the music bed only while the original track is audible.
export const attenuation = (db = 14) => 10 ** (-db / 20);

import type { Piece } from "./arrange";
// A quiet close caps the music at its normal dialogue level during the
// final photo. A ceiling never raises a bed already reduced for a speaker.
// Keep the same half-cosine transition in the preview and in the renderer.
type Pause = { start: number; end: number };
// A closing shot may be deliberately unscored. Reaching the ceiling
// after the music has already stopped would miss the final chord.
export function endingRamp(total: number, pauses: readonly Pause[] = []) {
  const last = pauses.at(-1);
  const scored = last?.end === total ? last.start : total;
  const end = Math.max(1, scored - Math.min(120, Math.floor(scored / 5)));
  const start = Math.max(
    0,
    end - Math.min(180, Math.max(1, Math.floor(scored / 3))),
  );
  return { start, end, level: attenuation(18) };
}
export function endingGain(
  total: number,
  frame: number,
  pauses: readonly Pause[] = [],
) {
  const { start, end, level } = endingRamp(total, pauses);
  const t = Math.min(
    1,
    Math.max(0, (frame - start) / Math.max(1, end - start)),
  );
  return level + ((1 - level) * (1 + Math.cos(Math.PI * t))) / 2;
}
export const downFrames = 10,
  upFrames = 18;
export function musicPauses(cuts: readonly Piece[]) {
  const windows: Pause[] = [];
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
