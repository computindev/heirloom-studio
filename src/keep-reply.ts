import { lengthOf, type Piece, type Sequence } from "./arrange";
import { creditTiming, finalImageFrames, openingTiming } from "./credit";
import { exchanges } from "./dialogue";
import type { Project } from "./schemas/commands";
import { editFrameLimit } from "./scores";

type Passage = Pick<Piece, "clipId" | "inFrame" | "outFrame">;
export type ReplyPlacement = {
  after: number;
  frame: number;
  reason: string;
  shot: Piece;
};

// The caller has revalidated this exact omitted interval against the publication.
// Insert only at an existing boundary, retaining each act and each chosen take.
export function placeReply(
  p: Project,
  passage: Passage,
): ReplyPlacement | { error: string } {
  const edl = p.edl!,
    catalog = p.catalog!;
  const cuts = edl.acts.flat();
  const duration = passage.outFrame - passage.inFrame;
  const total = duration + edl.durationFrames;
  if (total > editFrameLimit(p))
    return {
      error:
        "La pista no tiene duración suficiente para añadir el fragmento entero.",
    };
  const clips = new Map(catalog.clips.map((c) => [c.clipId, c]));
  const frames = (id: string) => clips.get(id)?.frames;
  const titleEnd = p.finish?.title
    ? openingTiming(total, cuts, frames, p.finish.lowerTitle).length
    : 0;
  const creditStart = p.finish?.credit
    ? creditTiming(total, finalImageFrames(cuts, frames)).start - duration
    : edl.durationFrames;
  const closing = cuts.at(-1)!;
  const keepEnding = !!(
    p.finish?.credit ||
    p.finish?.quietEnding ||
    clips.get(closing.clipId)?.photo ||
    closing.cutawayPhotoId ||
    edl.keptMoment?.clipId === closing.clipId
  );

  let anchor = 0,
    nearest = Infinity;
  for (const [i, c] of cuts.entries()) {
    if (c.clipId !== passage.clipId) continue;
    const gap = Math.max(
      passage.inFrame - c.outFrame,
      c.inFrame - passage.outFrame,
    );
    if (gap < 0) return { error: "Este fragmento ya aparece en la película." };
    if (gap < nearest) {
      nearest = gap;
      anchor = i + 1;
    }
  }
  // For a new source, try the end of the development, before the closing act.
  const preferred = anchor || cuts.length - edl.acts[2].length;
  let frame = 0;
  let best: { after: number; frame: number } | undefined;
  for (const [i, before] of cuts.entries()) {
    frame += lengthOf(before);
    const after = i + 1,
      next = cuts[after];
    if (frame < titleEnd || frame > creditStart || (!next && keepEnding))
      continue;
    if (next && before.clipId === next.clipId) {
      // A technical split, or two trims within the same exchange, remains
      // one passage even across act and microphone boundaries.
      if (
        before.outFrame === next.inFrame ||
        exchanges(clips.get(before.clipId)!).some(
          (v) =>
            before.inFrame < v.outFrame &&
            v.inFrame < before.outFrame &&
            next.inFrame < v.outFrame &&
            v.inFrame < next.outFrame,
        )
      )
        continue;
    }
    if (
      next &&
      clips.get(before.clipId)?.photo &&
      clips.get(next.clipId)?.photo
    )
      continue;
    best = { after, frame };
    // Always finish the related take if a later safe boundary exists.
    // Otherwise use the last safe cut before the chosen closing image.
    if (after >= preferred) break;
  }
  if (!best)
    return {
      error:
        "No hay un corte libre para añadir la voz sin interrumpir la grabación o los títulos.",
    };
  return {
    ...best,
    reason: !anchor
      ? "Este clip aún no aparece en la película."
      : best.after === anchor
        ? "Junto a otra toma del mismo clip."
        : "Aquí se conservan las tomas continuas y los títulos.",
    shot: {
      clipId: passage.clipId,
      inFrame: passage.inFrame,
      outFrame: passage.outFrame,
      keepOriginalAudio: true,
      muteMusic: true,
    },
  };
}

export function insertReply(
  acts: Sequence,
  { after, shot }: ReplyPlacement,
): Sequence {
  let start = 0;
  return acts.map((act) => {
    const offset = after - start;
    start += act.length;
    return offset > 0 && offset <= act.length
      ? [...act.slice(0, offset), shot, ...act.slice(offset)]
      : act;
  });
}
