import type { Project } from "../../schemas/commands";
import type { Draft } from "../../schemas/contracts";
import { completeAudioAt, exchanges, sensitiveAudio } from "../../dialogue";
import type { Piece } from "../../arrange";
import { EditRequestError } from "../../edit-request-error";
import { scoreFor } from "../../scores";
import { compile, withMoment } from "../editorial/bounds";

// The local planner, BYOK providers, CLI and MCP all have the same boundaries.
// A proposal is data only. It can never enqueue a render or change an original.
export function proposedEdit(p: Project, draft: typeof Draft.Type) {
  if (!p.edl || !p.catalog) throw Error("Primero completa el montaje inicial.");
  const edl = withMoment(
    compile(draft, p.catalog, p.revision + 1),
    p.catalog,
    p.edl.keptMoment,
  );
  if (edl.durationFrames > (scoreFor(p.musicId) ? 18000 : (p.musicFrames ?? 0)))
    throw new EditRequestError(
      "La propuesta supera la duración de la pista.",
      "revise_request",
      "Acorta el montaje para que quepa en la pista y vuelve a proponerlo.",
    );
  const before = p.edl.acts.flat(),
    after = edl.acts.flat();
  // A continuous exchange may cross several cuts, including act boundaries.
  // Never introduce a gap merely because each retained piece was heard before.
  const used = new Set(
    after.filter((c) => c.keepOriginalAudio).map((c) => c.clipId),
  );
  for (const clip of p.catalog.clips) {
    if (!used.has(clip.clipId)) continue;
    for (const cue of exchanges(clip)) {
      const spans = (cuts: Piece[]) =>
        cuts
          .filter(
            (c) =>
              c.clipId === clip.clipId &&
              c.keepOriginalAudio &&
              c.inFrame < cue.outFrame &&
              c.outFrame > cue.inFrame,
          )
          .map((c) => [
            Math.max(c.inFrame, cue.inFrame),
            Math.min(c.outFrame, cue.outFrame),
          ]);
      const next = spans(after);
      if (!next.length) continue;
      const complete = completeAudioAt(after, clip.clipId, cue) >= 0;
      if (complete && !sensitiveAudio(clip, cue)) continue;
      // Keep a deliberate manual decision on unrelated edits (e.g. a title).
      const prior = completeAudioAt(before, clip.clipId, cue) >= 0;
      if (
        (complete && prior) ||
        (!complete &&
          !prior &&
          JSON.stringify(spans(before)) === JSON.stringify(next))
      )
        continue;
      throw new EditRequestError(
        "Hay una conversación delicada o incompleta. Revisa el sonido en Montaje.",
        "review_in_studio",
        "Pide a la persona que revise el audio original en Montaje antes de proponer otro corte.",
      );
    }
  }
  return { ...edl, beatsHash: p.edl.beatsHash };
}
