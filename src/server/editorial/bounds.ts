import { validCarry, carryConflict } from "../../closing-sound";
import { musicPauses, validMusicPause } from "../../mix";
import { editableFrames } from "../../photo-time";
import {
  answerConflict,
  momentAt,
  momentConflict,
  validMoment,
} from "../../kept-moment";
import { Schema as S } from "effect";
import { Edl, Draft, type Catalog } from "../../schemas/contracts";
import type { Command } from "../../schemas/commands";
import { EdlValidationError } from "../effect/services";
import { createHash } from "node:crypto";
import { cutawayWindow } from "../../cutaway";
import { canUseOriginalAudio } from "../../dialogue";
export const hash = (data: unknown) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
function fail(reason: string): never {
  throw new EdlValidationError({ reason });
}
// Adapted from validateClipBounds (Reels) and validateRangeWithinDuration (ProEdit).
export function respectsMoment(
  cuts: readonly Edl["acts"][number][number][],
  c: Catalog,
  mark: Edl["keptMoment"],
) {
  return !mark || (validMoment(mark, c) && momentAt(cuts, mark) >= 0);
}
export function validate(e: Edl, c: Catalog) {
  const cuts = e.acts.flat();
  const ids = new Set<string>();
  if (
    c.clips.length !== new Set(c.clips.map((x) => x.clipId)).size ||
    hash(c) !== e.catalogHash
  )
    fail("El catálogo cambió.");
  if (!validCarry(c, cuts, e.keptMoment)) fail(carryConflict);
  if (!respectsMoment(cuts, c, e.keptMoment))
    fail(e.keptMoment?.answer ? answerConflict : momentConflict);
  if (
    cuts.every((c) => !c.keepOriginalAudio) &&
    musicPauses(cuts).some((w) => w.start === 0 && w.end === e.durationFrames)
  )
    fail("Activa la música o el sonido original en al menos una toma.");
  let total = 0;
  for (const cut of cuts) {
    const clip = c.clips.find((x) => x.clipId === cut.clipId);
    if (!clip || ids.has(cut.cutId))
      fail("Clip o corte desconocido o repetido.");
    ids.add(cut.cutId);
    if (
      cut.inFrame < 0 ||
      cut.outFrame - cut.inFrame < 15 ||
      cut.outFrame > editableFrames(clip)
    )
      fail("El corte debe durar al menos 0,5 s y caber en el clip.");
    if (!validMusicPause(cut, clip))
      fail("La pausa debe caber en la grabación original.");
    if (cut.cutawayPhotoId !== undefined) {
      const photo = c.clips.find((x) => x.clipId === cut.cutawayPhotoId);
      if (!photo?.photo || photo.hasAudio)
        fail("Elige una foto del catálogo para mostrar sobre la voz.");
      if (clip.photo || !cut.keepOriginalAudio)
        fail("Para mostrar la foto, conserva el audio original del vídeo.");
      if (!cutawayWindow(cut, photo.frames))
        fail("Elige una toma de al menos 2 s y una foto de al menos 1 s.");
    }
    if (cut.keepOriginalAudio && !clip.hasAudio)
      fail("El clip no tiene audio original.");
    if (
      cuts.some(
        (b) =>
          b !== cut &&
          b.clipId === cut.clipId &&
          cut.inFrame < b.outFrame &&
          cut.outFrame > b.inFrame,
      )
    )
      fail("El tramo elegido ya se usa en otro corte.");
    total += cut.outFrame - cut.inFrame;
  }
  if (total !== e.durationFrames) fail("Duración incoherente.");
  return e;
}
// Bind proposals and restored pictures to the owner's *current* choice.
// A historical snapshot owns neither the right to clear nor to reinstate it.
export function withMoment(next: Edl, c: Catalog, mark: Edl["keptMoment"]) {
  if (!next.keptMoment && !mark) return next;
  const { keptMoment, ...edl } = next;
  return validate(mark ? { ...edl, keptMoment: mark } : edl, c);
}
export function compile(
  d: typeof Draft.Type,
  c: Catalog,
  revision: number,
  locked = true,
) {
  const acts = d.acts.map((a, i) =>
    a.map((cut, j) => ({ ...cut, locked, cutId: i + "-" + j })),
  );
  return validate(
    S.decodeUnknownSync(Edl)({
      version: 1,
      revision,
      fps: 30,
      acts,
      catalogHash: hash(c),
      beatsHash: hash([]),
      durationFrames: acts
        .flat()
        .reduce((n, x) => n + x.outFrame - x.inFrame, 0),
    }),
    c,
  );
}
export function edit(
  e: Edl,
  c: Catalog,
  input: Extract<Command, { action: "edit" }>,
) {
  const a = input.change;
  if (!e.acts.flat().some((x) => x.cutId === input.cutId))
    fail("Corte desconocido.");
  const acts = e.acts.map((act) =>
    act.map((x) => {
      if (x.cutId !== input.cutId) return x;
      if (x.closingSound && a.op === "audio") fail(carryConflict);
      const next = { ...x, locked: true };
      if (a.op === "audio") next.keepOriginalAudio = a.keep;
      else if (a.op === "shorten") next.outFrame -= a.frames;
      else {
        if (x.cutawayPhotoId)
          fail("Quita la foto de la toma antes de sustituir la grabación.");
        if (next.clipId !== a.clipId) delete next.originalReduction;
        if (x.clipId !== a.clipId || x.inFrame !== a.start)
          delete next.musicPause;
        next.clipId = a.clipId;
        next.inFrame = a.start;
        next.outFrame = a.start + x.outFrame - x.inFrame;
        next.keepOriginalAudio &&= canUseOriginalAudio(
          c.clips.find((b) => b.clipId === a.clipId),
          next,
        );
      }
      return next;
    }),
  );
  return validate(
    S.decodeUnknownSync(Edl)({
      ...e,
      revision: e.revision + 1,
      acts,
      durationFrames: e.durationFrames - (a.op === "shorten" ? a.frames : 0),
    }),
    c,
  );
}
// Seed a manual, fully editable assembly. Split long selections until there are three acts.
export function assemble(c: Catalog) {
  const n = Math.min(c.clips.length, Math.floor(c.targetFrames / 15));
  const remaining = c.clips.slice(0, n).map((x) => x.frames);
  if (remaining.reduce((a, b) => a + b, 0) < c.targetFrames)
    fail("Falta metraje. Reduce la duración objetivo.");
  let left = c.targetFrames;
  const lengths = remaining.map(() => 0);
  while (left > 0) {
    const active = remaining.filter((x) => x > 0).length;
    const step = Math.max(1, Math.floor(left / active));
    remaining.forEach((cap, i) => {
      const m = Math.min(step, cap, left);
      lengths[i] += m;
      remaining[i] -= m;
      left -= m;
    });
  }
  // Two short sources may fill the timeline together even if neither can
  // fill it alone. Reserve two complete 15-frame beats in the first one.
  if (n === 2 && c.targetFrames < 60) {
    lengths[0] = 30;
    lengths[1] = c.targetFrames - 30;
  }
  const cuts = lengths.map((outFrame, i) => ({
    clipId: c.clips[i].clipId,
    inFrame: 0,
    outFrame,
    keepOriginalAudio: false,
  }));
  while (cuts.length < 3) {
    const a = cuts.reduce((x, y) =>
      y.outFrame - y.inFrame > x.outFrame - x.inFrame ? y : x,
    );
    const end = a.outFrame;
    a.outFrame = a.inFrame + Math.floor((end - a.inFrame) / (4 - cuts.length));
    cuts.splice(cuts.indexOf(a) + 1, 0, {
      ...a,
      inFrame: a.outFrame,
      outFrame: end,
    });
  }
  const acts = [
    cuts.slice(0, Math.ceil(cuts.length / 3)),
    cuts.slice(Math.ceil(cuts.length / 3), Math.ceil((2 * cuts.length) / 3)),
    cuts.slice(Math.ceil((2 * cuts.length) / 3)),
  ];
  return { acts };
}
