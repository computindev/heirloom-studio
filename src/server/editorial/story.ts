import { carryConflict } from "../../closing-sound";
import { EditRequestError } from "../../edit-request-error";
import {
  exchanges,
  candidate,
  canUseOriginalAudio,
  hasCompleteLaughter,
} from "../../dialogue";
import {
  audioRequest,
  eventList,
  keepLaughterRequest,
  laughterRequest,
  similar,
} from "../../arrange";
import { editableFrames } from "../../photo-time";
import { paceWeights, shotLength } from "../../pacing";
import type { Catalog, Edl } from "../../schemas/contracts";
import { assemble, validate } from "./bounds";
import type { Project } from "../../schemas/commands";

type Clip = Catalog["clips"][number];
type Cut = Edl["acts"][number][number];
const audible = (c: Clip) => [
  ...(c.laughter ?? []),
  ...(c.transcript ?? []),
  ...(c.voice ?? []),
];
const intersects = (
  x: { inFrame: number; outFrame: number },
  a: number,
  b: number,
) => x.outFrame > a && x.inFrame < b;

// Adapt ProEdit's beat alignment to three family-film beats, without commercial roles.
export function arcScore(c: Clip, act: number, style: Project["style"]) {
  const target = style === "lively" ? [0.55, 1, 0.72] : [0.28, 0.78, 0.4];
  const energy = c.emotionScore ?? c.motion ?? 0.45;
  const moment = (c.moments?.length ?? 0) > 0 || audible(c).length > 0;
  return (
    (c.visualQuality ?? 0.5) * 0.4 +
    (1 - Math.abs(energy - target[act])) * 0.6 +
    (act === 1 && moment ? 0.35 : 0)
  );
}
function bestStart(
  c: Clip,
  length: number,
  requested?: string,
  favorite?: ReturnType<typeof candidate>,
) {
  const candidates = eventList(c).filter(
    (x) =>
      x.outFrame - x.inFrame <= length && (!requested || x.kind === requested),
  );
  const best =
    (favorite && favorite.weight >= 3 ? favorite : undefined) ??
    candidates[0] ??
    (!requested ? exchanges(c)[0] : undefined);
  const center = best
    ? (best.inFrame + best.outFrame) / 2
    : (c.focusFrame ?? c.frames / 2);
  return Math.max(
    0,
    Math.min(c.frames - length, Math.round(center - length / 2)),
  );
}
export function storyDraft(
  cat: Catalog,
  style: Project["style"],
  protectVoices = false,
) {
  // A single recording may be split into technical acts. Frame them as
  // one continuous window so a late conversation can displace the setup.
  if (protectVoices && cat.clips.length === 1) {
    const clip = cat.clips[0];
    const draft = assemble(cat);
    const favorite = candidate(clip, cat.targetFrames, 1);
    if (favorite && favorite.weight >= 3) {
      const start = Math.max(
        0,
        Math.min(clip.frames - cat.targetFrames, favorite.inFrame - 8),
      );
      const shift = Math.max(start, favorite.outFrame - cat.targetFrames);
      for (const cut of draft.acts.flat()) {
        cut.inFrame += shift;
        cut.outFrame += shift;
      }
    }
    return draft;
  }
  const mixed =
    cat.clips.some((c) => c.photo) && cat.clips.some((c) => !c.photo);
  const chronological = !style || style === "classic";
  if (
    (!style || (chronological && cat.clips.length <= 2)) &&
    !cat.clips.some((c) => c.photo)
  )
    return assemble(cat);
  // Use each visual group once unless capacity would be insufficient.
  const unique: Clip[] = [],
    spare: Clip[] = [];
  for (const c of cat.clips)
    (unique.some((x) => similar(x, c)) ? spare : unique).push(c);
  let count = Math.min(
    unique.length,
    Math.max(3, Math.round(cat.targetFrames / (style === "lively" ? 45 : 90))),
    Math.floor(cat.targetFrames / 15),
  );
  const pool = [...unique, ...spare];
  const selected: Clip[] = [];
  const priorities = new Map(
    pool.map((c) => [c, candidate(c, cat.targetFrames, count)?.weight ?? 1]),
  );
  const priority = (c: Clip) => priorities.get(c) ?? 1;
  let capacity = 0;
  while (
    pool.length &&
    (selected.length < count || capacity < cat.targetFrames)
  ) {
    const act = Math.min(
      2,
      Math.floor((3 * selected.length) / Math.max(1, count)),
    );
    const ranked = pool.filter((c) => unique.includes(c));
    const options = ranked.length ? ranked : pool;
    // Give photos a beat to breathe, while letting live footage carry the arc.
    const desired =
      mixed && !chronological
        ? options.filter((c) => !!c.photo === (selected.length % 3 === 1))
        : [];
    // Cover the full album instead of filling a chronicle with its first photos.
    const position = Math.min(1, selected.length / Math.max(1, count - 1));
    const rank = (item: Clip) =>
      chronological
        ? -Math.abs(
            cat.clips.indexOf(item) / Math.max(1, cat.clips.length - 1) -
              position,
          )
        : arcScore(item, act, style);
    // In a chronological edit, keep the bookends. If the selected
    // interval would otherwise skip all photos or all video, reserve a
    // middle slot for the missing medium without moving the ending.
    const last = cat.clips.at(-1)!;
    const bridge =
      chronological &&
      mixed &&
      selected.length === count - 2 &&
      selected.every((x) => !!x.photo === !!last.photo)
        ? options.filter((x) => !!x.photo !== !!last.photo)
        : [];
    // Reserve a middle slot for a possible exchange, leaving time for
    // the bookends. Respect a required photo bridge in a mixed chronicle.
    const dialogue =
      protectVoices &&
      count >= 3 &&
      selected.length === Math.floor(count / 2) &&
      !selected.some((x) => exchanges(x).length && priority(x) >= 3)
        ? (bridge.length ? bridge : pool).filter(
            (x) =>
              (!chronological || x !== last) &&
              priority(x) > 0 &&
              (!selected.some((y) => exchanges(y).length) ||
                priority(x) >= 3) &&
              exchanges(x).some(
                (v) =>
                  v.outFrame - v.inFrame >= 27 &&
                  v.outFrame - v.inFrame <=
                    cat.targetFrames - 45 - 54 - 36 * (count - 3),
              ),
          )
        : [];
    const c = (
      dialogue.length
        ? dialogue
        : bridge.length
          ? bridge
          : desired.length
            ? desired
            : options
    ).sort(
      (a, b) =>
        (dialogue.length ? priority(b) - priority(a) : 0) || rank(b) - rank(a),
    )[0];
    selected.push(c);
    capacity += c.frames;
    pool.splice(pool.indexOf(c), 1);
  }
  if (chronological)
    selected.sort((a, b) => cat.clips.indexOf(a) - cat.clips.indexOf(b));
  const draft = assemble({
    ...cat,
    clips: selected as unknown as Catalog["clips"],
  });
  const cuts = draft.acts.flat();
  const ordered = cuts.map((x) => selected.find((c) => c.clipId === x.clipId)!);
  const vary = new Set(ordered).size === cuts.length;
  const weights = paceWeights(
    ordered,
    style === "intimate" ? 1 : style === "lively" ? 2 : 0,
  );
  let left = cat.targetFrames;
  for (const [i, x] of cuts.entries()) {
    const c = ordered[i];
    const length = vary
      ? shotLength(left, i, weights, ordered).length
      : x.outFrame - x.inFrame;
    left -= length;
    if (
      draft.acts.flat().filter((other) => other.clipId === x.clipId).length ===
      1
    ) {
      x.inFrame = bestStart(
        c,
        length,
        undefined,
        candidate(c, cat.targetFrames, cuts.length),
      );
      x.outFrame = x.inFrame + length;
    }
    x.keepOriginalAudio =
      audible(c).some((e) => intersects(e, x.inFrame, x.outFrame)) &&
      canUseOriginalAudio(c, x);
  }
  return draft;
}

export function protectSound(edl: Edl, catalog: Catalog) {
  return validate(
    {
      ...edl,
      acts: edl.acts.map((a) =>
        a.map((cut) => {
          const c = catalog.clips.find((c) => c.clipId === cut.clipId)!;
          if (cut.locked) return cut;
          const keepOriginalAudio =
            (cut.keepOriginalAudio ||
              audible(c).some((e) =>
                intersects(e, cut.inFrame, cut.outFrame),
              )) &&
            canUseOriginalAudio(c, cut);
          return { ...cut, keepOriginalAudio };
        }),
      ) as unknown as Edl["acts"],
    },
    catalog,
  );
}

// Local natural-language commands never send a prompt, catalog or footage off-device.
export function suggestScene(
  edl: Edl,
  cat: Catalog,
  id: string,
  instruction: string,
  eligible?: (clipId: string) => boolean,
) {
  const cut = edl.acts.flat().find((c) => c.cutId === id);
  if (!cut) throw new EditRequestError("Corte desconocido.", "read_project");
  if (cut.closingSound)
    throw new EditRequestError(
      carryConflict,
      "review_in_studio",
      carryConflict,
    );
  const { subject: text, mute, sound, muteMusic } = audioRequest(instruction);
  const source = cat.clips.find((c) => c.clipId === cut.clipId)!;
  const music = muteMusic === undefined ? {} : { muteMusic };
  const kind =
    laughterRequest.test(text) && !text.includes("sonris")
      ? "risa"
      : /sonri/.test(text)
        ? "sonrisa"
        : /abra/.test(text)
          ? "abrazo"
          : /habla|voz|conversa|dialogo/.test(text)
            ? "voz"
            : undefined;
  const lively = /accion|rapido|movimiento|energia/.test(text);
  const quiet = /calma|tranquil|seren/.test(text);
  const length = cut.outFrame - cut.inFrame;
  function replace(patch: Partial<Cut>) {
    if (
      patch.keepOriginalAudio &&
      !patch.clipId &&
      source.hasAudio &&
      !canUseOriginalAudio(source, cut!)
    )
      throw new EditRequestError(
        "Revisa la conversación en el ajuste fino antes de activar su sonido.",
        "revise_request",
        "Revisa el ajuste fino antes de activar el sonido.",
      );
    const next = { ...cut!, ...patch, locked: true };
    if (patch.clipId !== undefined || patch.muteMusic === false)
      delete next.musicPause;
    if (next.clipId !== cut!.clipId) delete next.originalReduction;
    const acts = edl.acts.map((a) =>
      a.map((x) => (x === cut ? next : x)),
    ) as unknown as Edl["acts"];
    return validate({ ...edl, revision: edl.revision + 1, acts }, cat);
  }
  if (keepLaughterRequest(instruction)) {
    if (!hasCompleteLaughter(source, cut))
      throw new EditRequestError(
        "No puedo confirmar una risa completa y segura en esta toma. Escucha la grabación en Montaje.",
        "revise_request",
        "Escucha la grabación en Montaje antes de cambiar el sonido.",
      );
    return replace({ keepOriginalAudio: true });
  }
  if (!kind && !lively && !quiet && !/otr[oa]|cambia|distint/.test(text)) {
    if (mute || sound) return replace({ ...music, keepOriginalAudio: !mute });
    if (muteMusic !== undefined) return replace(music);
    throw new EditRequestError(
      "Prueba «otra toma», «más movimiento», «busca una risa» o «sin audio».",
      "clarify_request",
    );
  }
  if (cut.cutawayPhotoId)
    throw new EditRequestError(
      "Quita la foto de la toma antes de sustituir la grabación.",
    );
  const others = edl.acts.flat().filter((x) => x !== cut);
  const requestedAudio = !mute && (sound || kind === "voz" || kind === "risa");
  const score = (c: Clip) =>
    (lively ? 1 : quiet ? -1 : 0) * (c.motion ?? 0) +
    (others.some((x) => x.clipId === c.clipId) ? 0 : 0.4) +
    (c.visualQuality ?? 0.5) * 0.2;
  for (const c of [...cat.clips].sort((a, b) => score(b) - score(a))) {
    const capacity = editableFrames(c);
    if (
      capacity < length ||
      eligible?.(c.clipId) === false ||
      (requestedAudio && !c.hasAudio) ||
      (c.photo && c.clipId === cut.clipId)
    )
      continue;
    const events = eventList(c).filter((e) => e.kind === kind);
    if (kind && !events.length) continue;
    const used = others.filter((x) => x.clipId === c.clipId);
    const starts = [
      bestStart(c, length, kind),
      ...events.map((e) => Math.min(capacity - length, e.inFrame)),
      0,
      capacity - length,
      ...used.map((x) => x.outFrame),
    ];
    for (const start of starts) {
      const end = start + length;
      if (
        end > capacity ||
        used.some((x) => intersects(x, start, end)) ||
        (cut.clipId === c.clipId && cut.inFrame === start)
      )
        continue;
      if (kind && !events.some((e) => start <= e.inFrame && e.outFrame <= end))
        continue;
      const window = { inFrame: start, outFrame: end };
      const safe =
        kind === "risa"
          ? hasCompleteLaughter(c, window)
          : canUseOriginalAudio(c, window);
      if ((requestedAudio || kind === "risa") && !safe) continue;
      return replace({
        clipId: c.clipId,
        ...window,
        ...music,
        keepOriginalAudio:
          safe && !mute && (requestedAudio || cut.keepOriginalAudio),
      });
    }
  }
  throw new EditRequestError(
    "No hay un tramo disponible con esas características y duración.",
  );
}
