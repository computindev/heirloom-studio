import { EditRequestError } from "./edit-request-error";

// dB of attenuation on the music bed only while the original track is audible.
export const attenuation = (db = 14) => 10 ** (-db / 20);

import type { Piece } from "./arrange";
import type { KeptMoment } from "./schemas/contracts";
export function setOriginalReduction(cut: Piece, db: number): Piece {
  const { originalReduction, ...original } = cut;
  if (db === 0) return original;
  if (db !== 6 && db !== 9)
    throw new EditRequestError("Elige 0, 6 o 9 dB para esta toma.");
  if (!cut.keepOriginalAudio)
    throw new EditRequestError("Activa el sonido original de esta toma.");
  return { ...original, originalReduction: db };
}

export function overlapsAnswer(cut: Piece, mark?: KeptMoment) {
  return (
    !!mark?.answer &&
    cut.clipId === mark.clipId &&
    cut.inFrame < mark.outFrame &&
    cut.outFrame > mark.inFrame
  );
}

// Meter and mix a continuous part of the protected recording once. A
// picture edit may split digital silence from its surrounding words. The
// same-mix run includes its handles, even across technical act boundaries.
export function answerAudioCuts<T extends Piece>(
  shots: readonly T[],
  mark?: KeptMoment,
) {
  if (!mark?.answer) return shots;
  const runs: T[][] = [];
  for (const shot of shots) {
    const run = runs.at(-1);
    const prev = run?.at(-1);
    if (
      run &&
      prev?.keepOriginalAudio &&
      shot.keepOriginalAudio &&
      shot.clipId === mark.clipId &&
      prev.clipId === shot.clipId &&
      prev.outFrame === shot.inFrame &&
      prev.originalReduction === shot.originalReduction &&
      !!prev.muteMusic === !!shot.muteMusic
    )
      run.push(shot);
    else runs.push([shot]);
  }
  return runs.flatMap((run) => {
    if (run.length === 1) return run;
    const merged = { ...run[0], outFrame: run.at(-1)!.outFrame };
    return overlapsAnswer(merged, mark) ? [merged] : run;
  });
}

type Pause = { start: number; end: number };

// Share the half-cosine ceiling between the monitor and FFmpeg. It can
// lower music that returns after speech, never raise an already quiet bed.
function ramp(scored: number) {
  const end = scored - Math.min(120, Math.floor(scored / 5));
  const start = end - Math.min(180, Math.floor(scored / 3));
  return { start, end, level: attenuation(18) };
}

// Only follow a pause within the closing window. When that entire window
// already has no score, changing an earlier scene would alter a different
// part of the story. A fully silent bed also needs no alternate mix.
export function hasScoredEnding(total: number, pauses: readonly Pause[]) {
  const last = pauses.at(-1);
  return last?.end !== total || last.start > ramp(total).start;
}
export function endingRamp(total: number, pauses: readonly Pause[] = []) {
  const last = pauses.at(-1);
  return ramp(
    last?.end === total && hasScoredEnding(total, pauses) ? last.start : total,
  );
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
// These are movie frames. A new pause takes over only when the score resumes.
export const quietReturn = { level: 0.4, hold: 45, rise: 180 } as const;

export function firstReturnShot(cuts: readonly Piece[]) {
  return cuts.findIndex((cut, i) => !cut.muteMusic && cuts[i - 1]?.muteMusic);
}

export function quietReturnGain(pauses: readonly Pause[], frame: number) {
  const last = pauses.findLast(({ end }) => end <= frame);
  if (!last) return 1;
  const { level, hold, rise } = quietReturn;
  const phase = Math.min(1, Math.max(0, (frame - last.end - hold) / rise));
  return level + ((1 - level) * (1 - Math.cos(Math.PI * phase))) / 2;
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
