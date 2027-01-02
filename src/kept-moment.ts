import {
  pausedSource,
  validMusicPause,
  downFrames,
  upFrames,
  musicPauses,
} from "./mix";
import type { Piece } from "./arrange";
import { Schema as S } from "effect";
import {
  sensitiveAudio,
  completeAudioAt,
  completeSourceAt,
  exchangeContext,
  exchanges,
} from "./dialogue";
import { editableFrames } from "./photo-time";
import { type Catalog, KeptMoment } from "./schemas/contracts";

export const momentConflict =
  "Este cambio altera la toma protegida o su sonido. Conserva sus límites y su mezcla o cambia la protección en Montaje.";

export const answerConflict =
  "Este cambio interrumpe la respuesta protegida o altera su mezcla. Deshaz el cambio o revisa la protección en Montaje.";

type Clip = Catalog["clips"][number];
type Span = Pick<Piece, "inFrame" | "outFrame">;
const sameMix = (
  a: Pick<Piece, "originalReduction" | "muteMusic">,
  b: typeof a,
) =>
  a.originalReduction === b.originalReduction &&
  !!a.muteMusic === !!b.muteMusic;
const sameSpan = (a: Span, b: Span) =>
  a.inFrame === b.inFrame && a.outFrame === b.outFrame;

// Store only transitions inside the interval. Splitting a shot with the same
// mix then has no effect, even across an act boundary or a new photograph.
function passageMix(cuts: readonly Piece[], first: number, range: Span) {
  const states: {
    at: number;
    muteMusic: boolean;
    originalReduction?: 6 | 9;
  }[] = [];
  function add(at: number, cut: Piece, muteMusic: boolean) {
    const state = {
      at,
      muteMusic,
      ...(cut.originalReduction && {
        originalReduction: cut.originalReduction,
      }),
    };
    const previous = states.at(-1);
    if (!previous || !sameMix(previous, state)) states.push(state);
  }
  for (let i = first; i < cuts.length; i++) {
    const cut = cuts[i];
    const start = Math.max(range.inFrame, cut.inFrame);
    const end = Math.min(range.outFrame, cut.outFrame);
    const pause = pausedSource(cut);
    add(
      start,
      cut,
      !!pause && pause.inFrame <= start && start < pause.outFrame,
    );
    if (pause && start < pause.inFrame && pause.inFrame < end)
      add(pause.inFrame, cut, true);
    if (pause && start < pause.outFrame && pause.outFrame < end)
      add(pause.outFrame, cut, false);
    if (cut.outFrame >= range.outFrame) break;
  }
  return states;
}

// A pause outside the marked interval can still fade music over the
// first or last words. Only the closest pause on either side matters.
// Distances travel with the recording, independent of its movie position.
function scoreEdges(cuts: readonly Piece[], first: number, range: Span) {
  const start = cuts
    .slice(0, first)
    .reduce(
      (n, c) => n + c.outFrame - c.inFrame,
      range.inFrame - cuts[first].inFrame,
    );
  const end = start + range.outFrame - range.inFrame;
  const windows = musicPauses(cuts);
  const before = windows.findLast((w) => w.start <= start);
  const after = windows.find((w) => w.end >= end);
  const edges: { previous?: number; next?: number } = {};
  if (before && before.end <= start && start - before.end < upFrames)
    edges.previous = start - before.end;
  // Export starts the downward ramp one 5 ms block before the monitor.
  if (after && after.start >= end && after.start - end <= downFrames)
    edges.next = after.start - end;
  return edges;
}

function compatibleEdges(
  cuts: readonly Piece[],
  first: number,
  mark: KeptMoment,
) {
  const edges = scoreEdges(cuts, first, mark);
  // Libraries predating partial pauses allowed any neighbouring whole-shot
  // mute. Preserve that behaviour while preventing a new partial fade.
  const expected =
    mark.scoreEdges ??
    scoreEdges(
      cuts.map(({ musicPause, ...cut }) => cut),
      first,
      mark,
    );
  return edges.previous === expected.previous && edges.next === expected.next;
}

function captureAnswer(
  cuts: readonly Piece[],
  first: number,
  clip: Clip,
  cue: Span,
  range: Span,
): KeptMoment {
  const [start, ...mixChanges] = passageMix(cuts, first, range);
  return {
    clipId: clip.clipId,
    sourceHash: clip.sourceHash,
    ...range,
    scoreEdges: scoreEdges(cuts, first, range),
    keepOriginalAudio: true,
    muteMusic: !!start.muteMusic,
    ...(start.originalReduction && {
      originalReduction: start.originalReduction,
    }),
    answer: { ...cue, mixChanges },
  };
}

const { lead, tail } = exchangeContext;
export function answerChoices(
  cuts: readonly Piece[],
  at: number,
  clip: Clip,
  context = false,
) {
  const selected = cuts[at];
  if (
    !selected?.keepOriginalAudio ||
    selected.clipId !== clip.clipId ||
    !clip.hasAudio ||
    clip.photo
  )
    return [];
  const cues = exchanges(clip);
  return cues.flatMap((cue, i) => {
    if (
      selected.outFrame <= cue.inFrame ||
      selected.inFrame >= cue.outFrame ||
      sensitiveAudio(clip, cue)
    )
      return [];
    let first = completeAudioAt(cuts, clip.clipId, cue);
    if (first < 0) return [];
    let range = cue;
    if (context) {
      let left = first,
        right = first;
      const joins = (a: Piece, b: Piece) =>
        a.clipId === b.clipId &&
        a.outFrame === b.inFrame &&
        a.keepOriginalAudio &&
        b.keepOriginalAudio;
      while (left > 0 && joins(cuts[left - 1], cuts[left])) left--;
      while (right + 1 < cuts.length && joins(cuts[right], cuts[right + 1]))
        right++;
      range = {
        inFrame: Math.max(
          cue.inFrame - lead,
          cuts[left].inFrame,
          cues[i - 1]?.outFrame ?? 0,
        ),
        outFrame: Math.min(
          cue.outFrame + tail,
          cuts[right].outFrame,
          cues[i + 1]?.inFrame ?? clip.frames,
        ),
      };
      first = completeAudioAt(cuts, clip.clipId, range);
      if (first < 0) return [];
    }
    return [captureAnswer(cuts, first, clip, cue, range)];
  });
}

export function keepShot(
  cut: Piece,
  catalog: Catalog,
  cuts: readonly Piece[] = [cut],
): KeptMoment {
  const source = catalog.clips.find((c) => c.clipId === cut.clipId);
  const first = cuts.indexOf(cut);
  if (!source || first < 0) throw Error(momentConflict);
  return S.decodeUnknownSync(KeptMoment)({
    ...cut,
    scoreEdges: scoreEdges(cuts, first, cut),
    sourceHash: source.sourceHash,
  });
}

export function validMoment(mark: KeptMoment, catalog: Catalog) {
  const source = catalog.clips.find((c) => c.clipId === mark.clipId);
  if (mark.answer) {
    const { answer } = mark;
    if (
      mark.musicPause !== undefined ||
      !source?.hasAudio ||
      source.photo ||
      !mark.keepOriginalAudio ||
      mark.cutawayPhotoId !== undefined ||
      mark.inFrame > answer.inFrame ||
      answer.outFrame > mark.outFrame ||
      answer.inFrame - mark.inFrame > lead ||
      mark.outFrame - answer.outFrame > tail ||
      !exchanges(source).some((cue) => sameSpan(cue, answer)) ||
      answer.mixChanges.some(
        (change, i, all) =>
          change.at <= (all[i - 1]?.at ?? mark.inFrame) ||
          change.at >= mark.outFrame ||
          sameMix(change, all[i - 1] ?? mark),
      )
    )
      return false;
  }
  return (
    source?.sourceHash === mark.sourceHash &&
    validMusicPause(mark, source) &&
    (mark.scoreEdges?.previous === undefined ||
      mark.scoreEdges.previous < upFrames) &&
    (mark.scoreEdges?.next === undefined ||
      mark.scoreEdges.next <= downFrames) &&
    mark.outFrame - mark.inFrame >= (mark.answer ? 1 : 15) &&
    mark.outFrame <= editableFrames(source) &&
    (!mark.keepOriginalAudio || source.hasAudio)
  );
}

// Technical splits can renumber the shot. Preserve both outer edges so a
// recording-only pause cannot spill into neighbouring frames. A centered
// picture depends on its entire parent shot and cannot move to a shorter one.
export function momentAt(cuts: readonly Piece[], mark: KeptMoment) {
  if (mark.answer) {
    const first = completeAudioAt(cuts, mark.clipId, mark);
    if (first < 0 || !compatibleEdges(cuts, first, mark)) return -1;
    const [start, ...changes] = passageMix(cuts, first, mark);
    return sameMix(start, mark) &&
      changes.length === mark.answer.mixChanges.length &&
      changes.every(
        (change, i) =>
          change.at === mark.answer!.mixChanges[i].at &&
          sameMix(change, mark.answer!.mixChanges[i]),
      )
      ? first
      : -1;
  }
  const first = completeSourceAt(
    cuts,
    mark.clipId,
    mark,
    (c) =>
      c.inFrame >= mark.inFrame &&
      c.outFrame <= mark.outFrame &&
      c.originalReduction === mark.originalReduction &&
      c.keepOriginalAudio === mark.keepOriginalAudio &&
      !!c.muteMusic === !!mark.muteMusic &&
      c.cutawayPhotoId === mark.cutawayPhotoId &&
      (!mark.cutawayPhotoId ||
        (c.inFrame === mark.inFrame && c.outFrame === mark.outFrame)),
  );
  if (first < 0 || !compatibleEdges(cuts, first, mark)) return -1;
  const expected = passageMix([mark], 0, mark);
  const actual = passageMix(cuts, first, mark);
  return expected.length === actual.length &&
    expected.every(
      (state, i) => state.at === actual[i].at && sameMix(state, actual[i]),
    )
    ? first
    : -1;
}

const equalMark = S.toEquivalence(KeptMoment);

export function sameMoment(a?: KeptMoment, b?: KeptMoment) {
  if (a?.answer || b?.answer) return !!a && !!b && equalMark(a, b);
  if (!a || !b) return a === b;
  const { scoreEdges: edges, ...shot } = b;
  return (
    a.sourceHash === b.sourceHash &&
    !!a.scoreEdges === !!edges &&
    a.scoreEdges?.previous === edges?.previous &&
    a.scoreEdges?.next === edges?.next &&
    momentAt([a], shot) === 0
  );
}
