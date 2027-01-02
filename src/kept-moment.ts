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
function captureAnswer(
  cuts: readonly Piece[],
  first: number,
  clip: Clip,
  cue: Span,
  range: Span,
): KeptMoment {
  const start = cuts[first];
  const mixChanges: Array<
    NonNullable<KeptMoment["answer"]>["mixChanges"][number]
  > = [];
  let previous = start;
  for (let i = first + 1; previous.outFrame < range.outFrame; i++) {
    const cut = cuts[i];
    if (!sameMix(previous, cut))
      mixChanges.push({
        at: cut.inFrame,
        muteMusic: !!cut.muteMusic,
        ...(cut.originalReduction && {
          originalReduction: cut.originalReduction,
        }),
      });
    previous = cut;
  }
  return {
    clipId: clip.clipId,
    sourceHash: clip.sourceHash,
    ...range,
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

export function keepShot(cut: Piece, catalog: Catalog): KeptMoment {
  const source = catalog.clips.find((c) => c.clipId === cut.clipId);
  if (!source) throw Error(momentConflict);
  return S.decodeUnknownSync(KeptMoment)({
    ...cut,
    sourceHash: source.sourceHash,
  });
}

export function validMoment(mark: KeptMoment, catalog: Catalog) {
  const source = catalog.clips.find((c) => c.clipId === mark.clipId);
  if (mark.answer) {
    const { answer } = mark;
    if (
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
    if (first < 0 || !sameMix(cuts[first], mark)) return -1;
    let changed = 0;
    for (let i = first + 1; cuts[i - 1].outFrame < mark.outFrame; i++) {
      if (sameMix(cuts[i - 1], cuts[i])) continue;
      const expected = mark.answer.mixChanges[changed++];
      if (
        !expected ||
        expected.at !== cuts[i].inFrame ||
        !sameMix(expected, cuts[i])
      )
        return -1;
    }
    return changed === mark.answer.mixChanges.length ? first : -1;
  }
  return completeSourceAt(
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
}

const equalMark = S.toEquivalence(KeptMoment);

export function sameMoment(a?: KeptMoment, b?: KeptMoment) {
  if (a?.answer || b?.answer) return !!a && !!b && equalMark(a, b);
  return a && b
    ? a.sourceHash === b.sourceHash && momentAt([a], b) === 0
    : a === b;
}
