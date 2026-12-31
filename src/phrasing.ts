import { exchanges, reading, highlights } from "./dialogue";
export { exchanges } from "./dialogue";
import type { Catalog } from "./schemas/contracts";
import type { Piece, Sequence } from "./arrange";

type Clip = Catalog["clips"][number];
type Span = { inFrame: number; outFrame: number };
const span = (x: Span) => x.outFrame - x.inFrame;
const overlap = (a: Span, b: Span) =>
  a.inFrame < b.outFrame && b.inFrame < a.outFrame;

type Run = {
  first: number;
  last: number;
  clip: Clip;
  source: Span;
  voices: Span[];
};
function runs(cuts: Piece[], cat: Catalog) {
  const list: Run[] = [];
  for (const [i, cut] of cuts.entries()) {
    const prev = list.at(-1);
    if (
      prev?.clip.clipId === cut.clipId &&
      prev.source.outFrame === cut.inFrame
    ) {
      prev.last = i;
      prev.source.outFrame = cut.outFrame;
    } else {
      const clip = cat.clips.find((x) => x.clipId === cut.clipId)!;
      list.push({
        first: i,
        last: i,
        clip,
        source: { inFrame: cut.inFrame, outFrame: cut.outFrame },
        voices: exchanges(clip),
      });
    }
  }
  return list;
}
function limits(run: Run, all: Run[]) {
  let lo = 0,
    hi = run.clip.frames;
  for (const other of all) {
    if (other === run || other.clip !== run.clip) continue;
    if (other.source.outFrame <= run.source.inFrame)
      lo = Math.max(lo, other.source.outFrame);
    if (other.source.inFrame >= run.source.outFrame)
      hi = Math.min(hi, other.source.inFrame);
  }
  return { lo, hi };
}

export function clippedSpeech(acts: Sequence, cat: Catalog) {
  const cuts = acts.flat();
  return runs(cuts, cat).flatMap((run) => {
    const pieces = cuts.slice(run.first, run.last + 1);
    const partial = run.voices.find((e) => {
      if (!overlap(e, run.source)) return false;
      const audible = pieces.some((c) => c.keepOriginalAudio && overlap(e, c));
      if (
        !audible &&
        ["routine", "delicate"].includes(reading(run.clip, e)?.tone ?? "")
      )
        return false;
      return (
        e.inFrame < run.source.inFrame ||
        e.outFrame > run.source.outFrame ||
        (audible && pieces.some((c) => !c.keepOriginalAudio && overlap(e, c)))
      );
    });
    if (!partial) return [];
    // If the whole exchange is already in frame, only its microphone was cut.
    // Repairing it does not require borrowing time or remixing nearby music.
    const muted =
      partial.inFrame >= run.source.inFrame &&
      partial.outFrame <= run.source.outFrame
        ? pieces.flatMap((c, i) =>
            !c.keepOriginalAudio && overlap(partial, c) ? [run.first + i] : [],
          )
        : undefined;
    return [
      {
        at: run.first,
        last: run.last,
        seconds: Math.ceil(span(partial) / 3) / 10,
        ...(muted ? { muted } : {}),
      },
    ];
  });
}

// Work on a new assembly, never on locked edits. Borrow only from pictures
// with no recorded sound or catalogued gesture. Preserve total running time,
// order, three acts, all source boundaries and every continuous recording.
export function phrase(
  acts: Sequence,
  cat: Catalog,
  repairAt?: number,
  extraFrames = 0,
) {
  const cuts = acts.flat().map((c) => ({ ...c }));
  const list = runs(cuts, cat);
  const protectedRuns = new Set<Run>();
  const cues = new Map(
    list.map((run) => [
      run,
      run.voices
        .filter((e) => overlap(e, run.source))
        .map((e) => reading(run.clip, e)),
    ]),
  );
  const weight = (run: Run) =>
    Math.max(0, ...cues.get(run)!.map((c) => c?.weight ?? 1));
  const ranked = [...list].sort((a, b) => weight(b) - weight(a));
  const background = new Set<Run>();
  if (repairAt === undefined)
    for (const run of list) {
      const notes = cues.get(run)!;
      // Do not promote sensitive audio. Practical directions can give time
      // to another exchange, but never borrow from a manual repair.
      if (
        notes.some((n) => n?.tone === "delicate") ||
        (notes.length &&
          notes.every((n) => n?.tone === "routine") &&
          weight(ranked[0]) >= 3)
      ) {
        background.add(run);
        for (let i = run.first; i <= run.last; i++) {
          cuts[i].keepOriginalAudio = false;
          delete cuts[i].muteMusic;
        }
      }
    }
  const donors = list.filter(
    (r) =>
      r.first === r.last &&
      (!r.voices.length || background.has(r)) &&
      !r.clip.moments?.length &&
      !r.clip.laughter?.length &&
      !cuts[r.first].keepOriginalAudio &&
      !cuts[r.first].muteMusic,
  );
  function fit(
    run: Run,
    focus: Span,
    lead: number,
    tail: number,
    minimum: number,
  ) {
    let { lo, hi } = limits(run, list);
    // Leave unrelated phrases outside the handles, even with very long shots.
    for (const e of run.voices) {
      if (e.outFrame <= focus.inFrame) lo = Math.max(lo, e.outFrame);
      if (e.inFrame >= focus.outFrame) hi = Math.min(hi, e.inFrame);
    }
    // Keep all previously framed gestures and laughs. Sacrifice the extra
    // breathing room first, and decline the move if the events cannot coexist.
    const required = { inFrame: focus.inFrame, outFrame: focus.outFrame };
    for (const marker of [
      ...(run.clip.moments ?? []),
      ...(run.clip.laughter ?? []),
    ]) {
      if (
        marker.inFrame >= run.source.inFrame &&
        marker.outFrame <= run.source.outFrame
      ) {
        required.inFrame = Math.min(required.inFrame, marker.inFrame);
        required.outFrame = Math.max(required.outFrame, marker.outFrame);
      }
    }
    if (required.inFrame < lo || required.outFrame > hi) return false;
    const current = span(run.source);
    const pool = donors
      .filter((r) => r !== run && !protectedRuns.has(r))
      .map((r) => {
        const floor = r === list.at(-1) ? 54 : r === list[0] ? 45 : 36;
        return { r, free: Math.max(0, span(r.source) - floor) };
      });
    const maxLength = Math.min(
      hi - lo,
      current + (extraFrames || pool.reduce((sum, x) => sum + x.free, 0)),
    );
    if (maxLength < Math.max(current, span(required))) return false;
    const first = Math.max(
      lo,
      Math.min(required.inFrame, focus.inFrame - lead),
    );
    const last = Math.min(
      hi,
      Math.max(required.outFrame, focus.outFrame + tail),
    );
    const length = Math.min(
      maxLength,
      Math.max(current, last - first, minimum),
    );
    // If space is tight, give the words precedence over the handles.
    const start =
      last - first <= length
        ? Math.max(
            lo,
            last - length,
            Math.min(first, run.source.inFrame, hi - length),
          )
        : Math.min(required.inFrame, last - length);
    const window = { inFrame: start, outFrame: start + length };
    if (
      run.voices.some(
        (e) =>
          overlap(window, e) &&
          (e.inFrame < start || e.outFrame > window.outFrame),
      )
    )
      return false;
    // Only a separately accepted suggestion may lengthen the movie.
    // In that case keep every other shot untouched.
    let need = extraFrames ? 0 : length - current;
    const capacity = pool.reduce((sum, x) => sum + x.free, 0);
    let remaining = capacity;
    for (const { r, free } of pool) {
      if (!need) break;
      const take = Math.min(free, Math.round((need * free) / remaining));
      remaining -= free;
      const c = cuts[r.first];
      c.inFrame += Math.floor(take / 2);
      c.outFrame -= Math.ceil(take / 2);
      r.source = { inFrame: c.inFrame, outFrame: c.outFrame };
      need -= take;
    }
    let cursor = start;
    for (let i = run.first; i <= run.last; i++) {
      const cut = cuts[i],
        n = span(cut);
      cut.inFrame = cursor;
      cursor += n;
      cut.outFrame = i === run.last ? window.outFrame : cursor;
    }
    run.source = window;
    protectedRuns.add(run);
    return true;
  }
  for (const run of ranked) {
    if (
      background.has(run) ||
      !run.voices.length ||
      (repairAt !== undefined && run.first !== repairAt)
    )
      continue;
    const hits = run.voices.filter((e) => overlap(e, run.source));
    if (!hits.length) continue;
    let focus = { inFrame: hits[0].inFrame, outFrame: hits.at(-1)!.outFrame };
    let cue = reading(run.clip, focus);
    if (repairAt !== undefined && cue?.tone === "delicate") continue;
    let complete = fit(run, focus, 8, cue?.tail ?? 16, 0);
    // A high-priority exchange can still be too long once the other
    // performances have been protected. Failed fits never consume time.
    // A repair requested by the editor must stay on the original words.
    if (!complete && cue && repairAt === undefined) {
      for (const other of highlights(run.clip)) {
        if (other.weight < 1 || !fit(run, other, 8, other.tail, 0)) continue;
        focus = other;
        cue = other;
        complete = true;
        break;
      }
    }
    for (let i = run.first; i <= run.last; i++) {
      const cut = cuts[i];
      // Do not turn a truncated utterance into the centre of the mix.
      cut.keepOriginalAudio = complete;
      if (!complete || cue?.tone === "celebration" || cue?.tone === "routine")
        delete cut.muteMusic;
      else if (
        span(focus) >= 27 ||
        cue?.tone === "tender" ||
        cue?.tone === "memory"
      )
        cut.muteMusic = true;
    }
  }
  for (const run of list) {
    if (run.voices.length || repairAt !== undefined) continue;
    const closing = run === list.at(-1);
    const event = [
      ...(run.clip.laughter ?? []),
      ...(run.clip.moments ?? []),
    ].find((e) => overlap(e, run.source));
    if (event) {
      if (
        fit(run, event, 7, 18, 60) &&
        run.clip.hasAudio &&
        run.clip.laughter?.includes(event)
      )
        for (let i = run.first; i <= run.last; i++)
          cuts[i].keepOriginalAudio = true;
    } else if (
      closing &&
      (run.clip.photo || (run.clip.motion ?? 1) < 0.15) &&
      span(run.source) < 84
    ) {
      fit(run, run.source, 12, 12, 84);
    }
  }
  let i = 0;
  return acts.map((a) => a.map(() => cuts[i++]));
}
