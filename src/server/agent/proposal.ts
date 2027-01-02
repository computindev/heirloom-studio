import {
  carried,
  sameCarry,
  ownerCarry,
  checkCarriedSound,
} from "../../closing-sound";
import { plainLook, type Look } from "../../agent/types";
import type { Project } from "../../schemas/commands";
import type { Draft } from "../../schemas/contracts";
import { completeAudioAt, exchanges, sensitiveAudio } from "../../dialogue";
import { clean, type Piece } from "../../arrange";
import { draftPhotoChoices } from "../../draft-photo";
import { indexTimeline } from "../../comparison";
import { reviewPhotoReplacement } from "../../proposal-review";
import { EditRequestError } from "../../edit-request-error";
import { editFrameLimit } from "../../scores";
import { compile, withMoment, hash } from "../editorial/bounds";

// Numbered choices depend on the saved timeline, album order and failed
// index entries. These can change while another client is reviewing a draft.
export function checkedPhotoEditHash(p: Project, expected?: string) {
  if (
    !p.catalog ||
    !p.edl ||
    p.catalog.projectId !== p.id ||
    hash(p.catalog) !== p.edl.catalogHash
  )
    throw Error("El catálogo cambió. Vuelve a revisar el montaje.");
  const current = hash([
    p.edl,
    p.finish,
    p.musicId,
    p.musicFrames,
    p.run.id,
    Object.keys(p.indexErrors ?? {}).sort(),
  ]);
  if (p.edl.revision !== p.revision || (expected && current !== expected))
    throw Error("La edición cambió. Recarga el proyecto.");
  return current;
}

// A numbered change must remain reviewable against the saved film, even
// after several chat turns. A title or other finish can accompany it.
export function checkPhotoDraft(p: Project, acts: (typeof Draft.Type)["acts"]) {
  const saved = p.edl!,
    catalog = p.catalog!;
  if (editSnapshot(saved.acts) === editSnapshot(acts)) return;
  const change =
    saved.acts.length === acts.length &&
    saved.acts.every((act, i) => act.length === acts[i].length) &&
    reviewPhotoReplacement(
      indexTimeline(saved.acts.flat()),
      indexTimeline(acts.flat()),
      catalog.clips,
    );
  if (
    !change ||
    !draftPhotoChoices(
      p,
      { acts: clean(saved), keptMoment: saved.keptMoment },
      change.shot - 1,
    ).some((c) => c.clipId === catalog.clips[change.afterPhoto - 1].clipId)
  )
    throw new EditRequestError(
      "Revisa primero el cambio de foto o deshaz la prueba antes de cambiar otra toma.",
      "clarify_request",
    );
}

// The local planner, BYOK providers, CLI and MCP all have the same boundaries.
// A proposal is data only. It can never enqueue a render or change an original.
export function proposedEdit(p: Project, draft: typeof Draft.Type) {
  if (!p.edl || !p.catalog) throw Error("Primero completa el montaje inicial.");
  const edl = withMoment(
    compile(draft, p.catalog, p.revision + 1),
    p.catalog,
    p.edl.keptMoment,
  );
  if (!sameCarry(carried(p.edl.acts.flat()), carried(edl.acts.flat())))
    throw new EditRequestError(ownerCarry, "review_in_studio");
  checkCarriedSound(p, edl);
  if (edl.durationFrames > editFrameLimit(p))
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

export const savedEditNotice =
  "La prueba coincide con la versión guardada. No quedan cambios por revisar.";

// Optional mix and transition properties carry defaults. An explicit default
// must not turn a repeated instruction into a new version of the film.
export function editSnapshot(
  acts: (typeof Draft.Type)["acts"],
  finish: Look = plainLook,
) {
  return JSON.stringify([
    acts.map((act) =>
      act.map((c) => [
        c.clipId,
        c.inFrame,
        c.outFrame,
        c.keepOriginalAudio,
        c.originalReduction ?? 0,
        !!c.muteMusic,
        c.cutawayPhotoId,
        ...(c.closingSound
          ? [
              [
                "closingSound",
                c.closingSound.clipId,
                c.closingSound.inFrame,
                c.closingSound.outFrame,
                c.closingSound.wasMuted,
              ],
            ]
          : []),
        ...(c.musicPause
          ? [[c.musicPause.inFrame, c.musicPause.outFrame]]
          : []),
      ]),
    ),
    finish.title,
    finish.credit,
    finish.color,
    finish.dissolve,
    !!finish.crossfade,
    finish.duckDb ?? 14,
    finish.sourceReduction ?? 0,
    !!finish.softenAmbience,
    !!finish.reduceWind,
    !!finish.quietEnding,
    !!finish.quietEnding && !!finish.photoEnding,
    !!finish.quietReturn,
    !!finish.musicBridge,
    !!finish.largeCards,
    !!finish.title && !!finish.lowerTitle,
  ]);
}
