import { cutawayWindow } from "./cutaway";
import { lengthOf, type Piece } from "./arrange";

// Movie time is the only shared coordinate. A photo inserted in the middle
// of a run can move every later shot number without moving the recordings.
export function indexTimeline(
  cuts: readonly Piece[],
  photoFrames?: ReadonlyMap<string, number>,
) {
  let frames = 0;
  const shots = cuts.map((cut, index) => {
    const start = frames;
    frames += lengthOf(cut);
    const overlay = cutawayWindow(
      cut,
      cut.cutawayPhotoId ? photoFrames?.get(cut.cutawayPhotoId) : undefined,
    );
    return { cut, index, start, end: frames, overlay };
  });
  function locate(request: number) {
    const frame = Math.max(0, Math.min(frames - 1, request));
    let lo = 0,
      hi = shots.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (frame < shots[mid].end) hi = mid;
      else lo = mid + 1;
    }
    return { index: lo, offset: frame - shots[lo].start, frame };
  }
  return { shots, frames, locate };
}

type Timeline = ReturnType<typeof indexTimeline>;

export type ReviewSide =
  "closed" | "proposal" | "saved" | "different" | "missing";

// A change of shot number alone is harmless. A change of source or time
// within that source would apply an instruction to a different moment.
export function comparisonSide(
  before: Timeline,
  after: Timeline,
  frame: number,
): ReviewSide {
  if (frame >= after.frames) return "missing";
  const at = before.locate(frame),
    to = after.locate(frame);
  function photo(t: Timeline, pos: typeof at) {
    const { overlay, cut } = t.shots[pos.index];
    return overlay && pos.offset >= overlay.start && pos.offset < overlay.end
      ? cut.cutawayPhotoId
      : undefined;
  }
  const a = before.shots[at.index].cut,
    b = after.shots[to.index].cut;
  return a.clipId === b.clipId &&
    a.inFrame + at.offset === b.inFrame + to.offset &&
    photo(before, at) === photo(after, to)
    ? "saved"
    : "different";
}

// A changed range ends at the next identical shot. Compare at exact times
// so resuming the same film after a retimed run isn't a chain of false edits.
export function changedRanges(before: Timeline, after: Timeline) {
  const starts = new Set(before.shots.map((x) => x.start));
  for (const shot of after.shots) starts.add(shot.start);
  const ranges: number[] = [];
  let changing = false;
  for (const time of [...starts].sort((a, b) => a - b)) {
    const a = before.shots[before.locate(time).index],
      b = after.shots[after.locate(time).index];
    const same =
      a.start === b.start &&
      a.end === b.end &&
      a.cut.clipId === b.cut.clipId &&
      a.cut.inFrame === b.cut.inFrame &&
      a.cut.originalReduction === b.cut.originalReduction &&
      a.cut.keepOriginalAudio === b.cut.keepOriginalAudio &&
      !!a.cut.muteMusic === !!b.cut.muteMusic &&
      a.cut.cutawayPhotoId === b.cut.cutawayPhotoId;
    if (!same && !changing) ranges.push(time);
    changing = !same;
  }
  return ranges;
}

// Pure removals have two useful coordinates: the first missing saved frame
// and the point where playback resumes in the shorter film. A general
// reorder, replacement or mix change needs the usual movie-time comparison.
export function removedIntervals(before: Timeline, after: Timeline) {
  const removed: { shot: number; start: number; end: number; join: number }[] =
    [];
  if (after.frames >= before.frames) return removed;
  let index = 0;
  for (const saved of before.shots) {
    const next = after.shots[index];
    const a = saved.cut,
      b = next?.cut;
    if (b && a.clipId === b.clipId && a.inFrame === b.inFrame) {
      if (
        b.outFrame > a.outFrame ||
        a.keepOriginalAudio !== b.keepOriginalAudio ||
        !!a.muteMusic !== !!b.muteMusic ||
        a.originalReduction !== b.originalReduction ||
        a.cutawayPhotoId !== b.cutawayPhotoId
      )
        return [];
      if (b.outFrame < a.outFrame)
        removed.push({
          shot: saved.index + 1,
          start: saved.start + lengthOf(b),
          end: saved.end,
          join: next.end,
        });
      index++;
    } else {
      removed.push({
        shot: saved.index + 1,
        start: saved.start,
        end: saved.end,
        join: next?.start ?? after.frames,
      });
    }
  }
  return index === after.shots.length ? removed : [];
}
