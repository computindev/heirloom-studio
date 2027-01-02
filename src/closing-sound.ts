import type { Piece, Sequence } from "./arrange";
import type { Catalog, Edl, KeptMoment } from "./schemas/contracts";
import type { Project } from "./schemas/commands";
import { archivalSilence } from "./archival-silence";

type Sound = NonNullable<Piece["closingSound"]>;
export const carryConflict =
  "Para cambiar este cierre, quita primero la continuación de la grabación en Montaje.";
export const ownerCarry =
  "Escucha y elige el sonido de la última foto en Montaje.";
export const carried = (cuts: readonly Piece[]) =>
  cuts.find((c) => c.closingSound)?.closingSound;
export function sameCarry(a?: Sound, b?: Sound) {
  return (
    a?.clipId === b?.clipId &&
    a?.inFrame === b?.inFrame &&
    a?.outFrame === b?.outFrame &&
    a?.wasMuted === b?.wasMuted
  );
}

// The still occupies its usual picture interval. Only audio can use the
// adjacent recording, once, immediately after the original shot.
function span(catalog: Catalog, cuts: readonly Piece[], mark?: KeptMoment) {
  const last = cuts.at(-1),
    anchor = cuts.at(-2);
  if (
    !last ||
    !anchor ||
    !anchor.keepOriginalAudio ||
    !anchor.muteMusic ||
    anchor.cutawayPhotoId ||
    anchor.musicPause ||
    anchor.closingSound ||
    last.keepOriginalAudio ||
    last.cutawayPhotoId ||
    last.musicPause ||
    last.originalReduction ||
    mark?.answer ||
    mark?.clipId === last.clipId ||
    mark?.closingSound
  )
    return;
  const photo = catalog.clips.find((c) => c.clipId === last.clipId),
    clip = catalog.clips.find((c) => c.clipId === anchor.clipId);
  if (
    !photo?.photo ||
    photo.hasAudio ||
    !clip?.hasAudio ||
    clip.photo ||
    clip.voice?.length !== 0 ||
    clip.transcript?.length ||
    clip.reservedVoice?.length ||
    clip.laughter?.length ||
    clip.moments?.length
  )
    return;
  const inFrame = anchor.outFrame,
    duration = last.outFrame - last.inFrame,
    outFrame = inFrame + duration;
  if (
    duration < 15 ||
    duration > 180 ||
    outFrame > clip.frames ||
    cuts
      .slice(0, -2)
      .some(
        (c) =>
          c.clipId === clip.clipId &&
          c.inFrame < outFrame &&
          c.outFrame > inFrame,
      )
  )
    return;
  return { clip, photo, inFrame, outFrame };
}

export function validCarry(
  catalog: Catalog,
  cuts: readonly Piece[],
  mark?: KeptMoment,
) {
  const sound = carried(cuts);
  if (!sound) return !mark?.closingSound;
  if (!cuts.at(-1)?.muteMusic || cuts.slice(0, -1).some((c) => c.closingSound))
    return false;
  const expected = span(catalog, cuts, mark);
  return (
    !!expected &&
    sound.clipId === expected.clip.clipId &&
    sound.inFrame === expected.inFrame &&
    sound.outFrame === expected.outFrame
  );
}

function observed(
  p: Project,
  range: NonNullable<ReturnType<typeof span>>,
  portable = false,
) {
  const { clip, photo, inFrame, outFrame } = range,
    evidence = p.evidence?.[clip.clipId];
  const levels = evidence?.levels;
  if (
    p.mode !== "manual" ||
    !p.protectVoices ||
    p.voiceNote ||
    p.musicId === archivalSilence ||
    p.finish?.reduceWind ||
    evidence?.provider !== "local" ||
    evidence.localTranscriptionIssue ||
    evidence.audioModel !== "Silero VAD v6 · local" ||
    !levels ||
    levels.length !== Math.ceil(clip.frames / 3) ||
    /[^0-9a-f]/.test(levels) ||
    !/[1-9a-f]/.test(
      levels.slice(Math.ceil(inFrame / 3), Math.floor(outFrame / 3)),
    ) ||
    [clip, photo].some(
      (c) =>
        Object.hasOwn(p.indexErrors ?? {}, c.clipId) ||
        (!portable && !p.editingDigests?.[c.clipId]),
    )
  )
    return false;
  return true;
}
export function canCarry(
  p: Project,
  cuts: readonly Piece[],
  mark?: KeptMoment,
) {
  if (!p.catalog || carried(cuts) || p.catalog.projectId !== p.id) return;
  const range = span(p.catalog, cuts, mark);
  if (!range || !observed(p, range)) return;
  return {
    clipId: range.clip.clipId,
    inFrame: range.inFrame,
    outFrame: range.outFrame,
    wasMuted: !!cuts.at(-1)!.muteMusic,
  };
}
export function carrySound(p: Project, acts: Sequence, mark?: KeptMoment) {
  const cuts = acts.flat();
  const sound = canCarry(p, cuts, mark);
  if (!sound) return;
  return acts.map((a) =>
    a.map((c) =>
      c === cuts.at(-1) ? { ...c, closingSound: sound, muteMusic: true } : c,
    ),
  );
}
export function removeCarry(acts: Sequence): Sequence {
  return acts.map((a) =>
    a.map((c) => {
      if (!c.closingSound) return c;
      const { closingSound, muteMusic, ...photo } = c;
      return closingSound.wasMuted ? { ...photo, muteMusic: true } : photo;
    }),
  );
}
export function checkedCarry(
  p: Project,
  cuts: readonly Piece[],
  mark?: KeptMoment,
  portable = false,
) {
  const range = p.catalog && span(p.catalog, cuts, mark);
  return (
    !!range &&
    !!p.catalog &&
    validCarry(p.catalog, cuts, mark) &&
    observed(p, range, portable)
  );
}
export function checkCarriedSound(p: Project, edl?: Edl) {
  const cuts = edl?.acts.flat();
  if (!cuts || !carried(cuts)) return;
  if (!checkedCarry(p, cuts, edl?.keptMoment)) throw Error(carryConflict);
}

// Keep the audio representation out of picture, subtitle and shot time.
export function recordingCuts<T extends Piece>(
  shots: readonly T[],
): readonly T[] {
  if (!carried(shots)) return shots;
  return shots.map((shot, i) => {
    const sound = shot.closingSound;
    if (!sound) return shot;
    const previous = shots[i - 1];
    return {
      ...shot,
      clipId: sound.clipId,
      inFrame: sound.inFrame,
      outFrame: sound.outFrame,
      keepOriginalAudio: true,
      ...(previous?.originalReduction && {
        originalReduction: previous.originalReduction,
      }),
    };
  });
}

// Include the complete saved edit and source pins. A private draft can
// check the same receipt locally without uploading any of its contents.
export function closingSubject(p: Project, sound: Sound) {
  return [
    "closing-1",
    p.id,
    p.revision,
    p.run.id,
    p.output,
    p.grid,
    p.edl,
    p.finish,
    p.editingDigests,
    {
      clipId: sound.clipId,
      inFrame: sound.inFrame,
      outFrame: sound.outFrame,
      wasMuted: sound.wasMuted,
    },
  ];
}

export function closingIdentity(
  p: Project,
  photoId: string,
  sound: Sound,
  review?: string,
) {
  return JSON.stringify([
    p.id,
    p.run.id,
    p.revision,
    p.edl?.catalogHash,
    p.editingDigests?.[photoId],
    p.editingDigests?.[sound.clipId],
    sound.clipId,
    sound.inFrame,
    sound.outFrame,
    review,
  ]);
}
