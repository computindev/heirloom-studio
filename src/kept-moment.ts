import type { Piece } from "./arrange";
import { Schema as S } from "effect";
import { completeSourceAt } from "./dialogue";
import { editableFrames } from "./photo-time";
import { type Catalog, KeptMoment } from "./schemas/contracts";

export const momentConflict =
  "Este cambio altera la toma protegida o su sonido. Conserva sus límites y su mezcla o cambia la protección en Montaje.";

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
  return (
    source?.sourceHash === mark.sourceHash &&
    mark.outFrame - mark.inFrame >= 15 &&
    mark.outFrame <= editableFrames(source) &&
    (!mark.keepOriginalAudio || source.hasAudio)
  );
}

// Technical splits can renumber the shot. Preserve both outer edges so a
// recording-only pause cannot spill into neighbouring frames. A centered
// picture depends on its entire parent shot and cannot move to a shorter one.
export function momentAt(cuts: readonly Piece[], mark: KeptMoment) {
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

export function sameMoment(a?: KeptMoment, b?: KeptMoment) {
  return a && b
    ? a.sourceHash === b.sourceHash && momentAt([a], b) === 0
    : a === b;
}
