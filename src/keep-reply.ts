import type { Piece, Sequence } from "./arrange";
import { answerAudioCuts } from "./mix";
import { indexTimeline } from "./comparison";
import { bridgeCurves, closingMix, photoRuns } from "./music-bridge";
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
  const shot: Piece = {
    clipId: passage.clipId,
    inFrame: passage.inFrame,
    outFrame: passage.outFrame,
    keepOriginalAudio: true,
    muteMusic: true,
  };
  const finish = p.finish;
  const recordings = answerAudioCuts(cuts, edl.keptMoment);
  const photoEnding = closingMix(finish, recordings, catalog.clips);
  const bridgeEdges = new Set<number>();
  if (finish?.musicBridge && finish.duckDb !== 0) {
    for (const run of photoRuns(recordings, catalog.clips)) {
      bridgeEdges.add(run.end);
      if (bridgeCurves([run], () => true).some((curve) => curve.symmetric))
        bridgeEdges.add(run.start);
    }
  }
  const closing = cuts.at(-1)!;
  const keepEnding = !!(
    p.finish?.credit ||
    p.finish?.quietEnding ||
    clips.get(closing.clipId)?.photo ||
    closing.cutawayPhotoId ||
    edl.keptMoment?.clipId === closing.clipId
  );

  let anchor = 0,
    nearest = Infinity,
    earliest = 1,
    latest = cuts.length;
  for (const [i, c] of cuts.entries()) {
    if (c.clipId !== passage.clipId) continue;
    const gap = Math.max(
      passage.inFrame - c.outFrame,
      c.inFrame - passage.outFrame,
    );
    if (gap < 0) return { error: "Este fragmento ya aparece en la película." };
    if (c.outFrame <= passage.inFrame) earliest = i + 1;
    else latest = Math.min(latest, i);
    if (gap < nearest) {
      nearest = gap;
      anchor = i + 1;
    }
  }
  // For a new source, try the end of the development, before the closing act.
  const preferred = anchor || cuts.length - edl.acts[2].length;
  const { shots } = indexTimeline(cuts);
  // Keep the opening. Try the same recording in order before allowing
  // a flashback around an existing title, protected exchange or mix.
  const inOrder = (after: number) => earliest <= after && after <= latest;
  const nearby = [
    ...shots.slice(preferred - 1),
    ...shots.slice(0, preferred - 1).reverse(),
  ];
  const boundaries = [
    ...nearby.filter((s) => inOrder(s.index + 1)),
    ...nearby.filter((s) => !inOrder(s.index + 1)),
  ];
  for (const { index, cut: before, end: frame } of boundaries) {
    const after = index + 1,
      next = cuts[after];
    if ((!next && keepEnding) || bridgeEdges.has(frame)) continue;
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
    if (finish?.title || finish?.credit || photoEnding) {
      // A touching source interval can extend the image under a card.
      // Use the proposed shots and the same timing as preview and export.
      const draft = [...cuts.slice(0, after), shot, ...cuts.slice(after)];
      if (
        finish?.title &&
        frame < openingTiming(total, draft, frames, finish.lowerTitle).length
      )
        continue;
      if (
        finish?.credit &&
        frame + duration >
          creditTiming(total, finalImageFrames(draft, frames)).start
      )
        continue;
      if (
        photoEnding &&
        !closingMix(
          finish,
          answerAudioCuts(draft, edl.keptMoment),
          catalog.clips,
        )
      )
        continue;
    }
    return {
      after,
      frame,
      shot,
      reason: !anchor
        ? "Este clip aún no aparece en la película."
        : !inOrder(after)
          ? "Habrá un salto atrás en la grabación. Comprueba cómo se siente antes de guardar."
          : next?.clipId === shot.clipId
            ? "Antes de la toma siguiente, en el orden en que se grabaron."
            : after === anchor
              ? "Junto a otra toma del mismo clip."
              : "Aquí la voz queda fuera de los títulos y conserva las tomas y su mezcla.",
    };
  }
  return {
    error:
      "No hay un corte libre que conserve las tomas, los títulos y la mezcla elegida.",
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
