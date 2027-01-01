import type { Piece } from "./arrange";
import type { Catalog } from "./schemas/contracts";
import { attenuation } from "./mix";

// An unscanned microphone might carry words. A detected exchange, a
// deliberate music pause and a laugh keep the original edge treatment.
export function ambientEdge(cut: Piece, clip?: Catalog["clips"][number]) {
  if (
    !clip ||
    !cut.keepOriginalAudio ||
    cut.muteMusic ||
    !Array.isArray(clip.voice)
  )
    return false;
  return ![
    ...clip.voice,
    ...(clip.reservedVoice ?? []),
    ...(clip.transcript ?? []),
    ...(clip.laughter ?? []),
  ].some((e) => e.inFrame < cut.outFrame && e.outFrame > cut.inFrame);
}

export function connectedRecording(cuts: readonly Piece[], i: number) {
  const c = cuts[i],
    before = cuts[i - 1],
    after = cuts[i + 1];
  return (
    (before?.keepOriginalAudio &&
      before.clipId === c.clipId &&
      before.outFrame === c.inFrame) ||
    (after?.keepOriginalAudio &&
      after.clipId === c.clipId &&
      after.inFrame === c.outFrame)
  );
}

// A run contains only consecutive scored photographs; neither a muted
// microphone nor a photo overlay on video establishes a recording anchor.
export function photoRuns(
  cuts: readonly Piece[],
  clips: readonly Catalog["clips"][number][],
) {
  const byId = new Map(clips.map((c) => [c.clipId, c]));
  const runs: {
    start: number;
    end: number;
    first: number;
    after: number;
    before?: number;
  }[] = [];
  let frame = 0,
    first = -1,
    start = 0;
  for (const [i, cut] of cuts.entries()) {
    const clip = byId.get(cut.clipId);
    if (clip?.photo && !cut.keepOriginalAudio && !cut.muteMusic) {
      if (first < 0) {
        first = i;
        start = frame;
      }
    } else {
      if (first >= 0 && clip?.hasAudio && ambientEdge(cut, clip)) {
        const prev = cuts[first - 1];
        const prevClip = prev && byId.get(prev.clipId);
        const before =
          prevClip?.hasAudio && ambientEdge(prev, prevClip)
            ? first - 1
            : undefined;
        runs.push({ first, start, end: frame, after: i, before });
      }
      first = -1;
    }
    frame += cut.outFrame - cut.inFrame;
  }
  return runs;
}

const halfCosine = (x: number) =>
  0.5 - 0.5 * Math.cos(Math.PI * Math.min(1, Math.max(0, x)));
type Run = ReturnType<typeof photoRuns>[number];
// Prefer the short bridge for a first audition. On a long run, start two
// seconds before the field recording so the editor hears the transition.
export function bridgeAudition(cuts: readonly Piece[], runs: readonly Run[]) {
  const bracketed = runs.find(
    (r) => r.before !== undefined && r.end - r.start <= 120,
  );
  const run = bracketed ?? runs[0];
  if (!run) return;
  const frame = bracketed ? run.start : Math.max(run.start, run.end - 60);
  let start = run.start;
  for (let shot = run.first; shot < run.after; shot++) {
    const end = start + cuts[shot].outFrame - cuts[shot].inFrame;
    if (frame < end) return { shot, offset: frame - start, frame };
    start = end;
  }
}
export type BridgeCurve = {
  start: number;
  end: number;
  rise: number;
  weight: number;
  lift: number;
  symmetric: boolean;
};

export function bridgeCurves(
  runs: readonly Run[],
  audible: (index: number) => boolean,
) {
  const curves: BridgeCurve[] = [];
  for (const { start, end, before, after } of runs) {
    if (!audible(after)) continue;
    const duration = end - start,
      approach = Math.min(1.25 * 30, duration);
    curves.push({
      start: end - approach,
      end,
      rise: approach,
      weight: 1,
      lift: 1,
      symmetric: false,
    });
    // The extra ceiling is at full depth through four seconds and fades
    // away by six. Longer runs retain the isolated approach only.
    const weight = halfCosine((6 * 30 - duration) / (2 * 30));
    if (weight > 0 && before !== undefined && audible(before)) {
      curves.push({
        start,
        end,
        rise: 1.75 * 30,
        weight,
        lift: 0.26,
        symmetric: true,
      });
    }
  }
  return curves;
}
export function bridgeGain(
  curves: readonly BridgeCurve[],
  frame: number,
  depth = 14,
) {
  let reduction = 0;
  for (const c of curves) {
    if (frame < c.start || frame >= c.end) continue;
    const distance = c.symmetric
      ? Math.min(frame - c.start, c.end - frame)
      : c.end - frame;
    reduction = Math.max(
      reduction,
      c.weight * (1 - c.lift * halfCosine(distance / c.rise)),
    );
  }
  return attenuation(depth * reduction);
}
