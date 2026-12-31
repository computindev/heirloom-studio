// Allocate the entire timeline before snapping to beats. Hold the opening and
// resolution, and let a reaction or a photo breathe between shorter action shots.
type Subject = {
  frames: number;
  photo?: boolean;
  motion?: number;
  voice?: readonly unknown[] | null;
  laughter?: readonly unknown[] | null;
  moments?: readonly unknown[];
};
export function paceWeights(clips: readonly Subject[], style: number) {
  return clips.map((clip, i) => {
    const focus =
      clip.voice?.length || clip.laughter?.length || clip.moments?.length;
    const interior =
      i === 0
        ? 1.19
        : i === clips.length - 1
          ? 1.38
          : clip.photo
            ? 1.03
            : 1 - (clip.motion ?? 0.3) * (style === 2 ? 0.44 : 0.21);
    const pulse =
      i > 0 && i < clips.length - 1 ? (i % 2 === 1 ? 0.92 : 1.04) : 1;
    return interior * pulse * (focus ? (style === 1 ? 1.35 : 1.18) : 1);
  });
}
export function shotLength(
  left: number,
  index: number,
  weights: number[],
  clips: readonly Subject[],
) {
  const tail = clips.slice(index + 1);
  const min = Math.max(15, left - tail.reduce((n, x) => n + x.frames, 0));
  const max = Math.min(clips[index].frames, left - 15 * tail.length);
  const desired = Math.round(
    (left * weights[index]) / weights.slice(index).reduce((n, x) => n + x, 0),
  );
  return { min, max, length: Math.max(min, Math.min(max, desired)) };
}
