import type { Project } from "../../schemas/commands";
import type { Draft } from "../../schemas/contracts";
import { canUseOriginalAudio } from "../../dialogue";
import { scoreFor } from "../../scores";
import { compile } from "../editorial/bounds";

// The local planner, BYOK providers, CLI and MCP all have the same boundaries.
// A proposal is data only. It can never enqueue a render or change an original.
export function proposedEdit(p: Project, draft: typeof Draft.Type) {
  if (!p.edl || !p.catalog) throw Error("Primero completa el montaje inicial.");
  const edl = compile(draft, p.catalog, p.revision + 1);
  if (edl.durationFrames > (scoreFor(p.musicId) ? 18000 : (p.musicFrames ?? 0)))
    throw Error("La propuesta supera la duración de la pista.");
  const audible = p.edl.acts.flat().filter((c) => c.keepOriginalAudio);
  const clips = new Map(p.catalog.clips.map((c) => [c.clipId, c]));
  for (const cut of edl.acts.flat()) {
    if (!cut.keepOriginalAudio) continue;
    if (
      audible.some(
        (c) =>
          c.clipId === cut.clipId &&
          c.inFrame === cut.inFrame &&
          c.outFrame === cut.outFrame,
      )
    )
      continue;
    if (!canUseOriginalAudio(clips.get(cut.clipId), cut))
      throw Error(
        "Hay una conversación delicada o incompleta. Revisa el sonido en Montaje.",
      );
  }
  return { ...edl, beatsHash: p.edl.beatsHash };
}
