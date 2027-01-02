import { canUseOriginalAudio, reading } from "./dialogue";
import { editFrameLimit } from "./scores";
import { clippedSpeech, phrase } from "./phrasing";
import {
  continuousVideo,
  lengthOf,
  similar,
  type Piece,
  type Sequence,
} from "./arrange";
import { editableFrames } from "./photo-time";
import { momentAt } from "./kept-moment";
import { pausedSource } from "./mix";
import type { KeptMoment } from "./schemas/contracts";
import type { Project } from "./schemas/commands";
import type { Catalog } from "./schemas/contracts";
type Clip = Catalog["clips"][number];
type Span = Pick<Piece, "inFrame" | "outFrame">;
const inside = (e: Span, c: Span) =>
  e.inFrame >= c.inFrame && e.outFrame <= c.outFrame;
const intersects = (e: Span, c: Span) =>
  e.inFrame < c.outFrame && c.inFrame < e.outFrame;
const sound = (c: Clip) => [
  ...(c.laughter ?? []),
  ...(c.transcript ?? []),
  ...(c.voice ?? []),
];
const cues = (c: Clip) => [...sound(c), ...(c.moments ?? [])];
const changesCue = (clip: Clip, cut: Piece, after: Piece) =>
  cues(clip).some(
    (e) =>
      (inside(e, cut) && !inside(e, after)) ||
      (intersects(e, after) && !inside(e, after)),
  );
export const replaceAt = (acts: Sequence, i: number, ...pieces: Piece[]) => {
  let index = 0;
  return acts.map((act) => act.map((c) => pieces[index++ - i] ?? c));
};

// Limit edits to the unused handles between neighbouring regions of the
// same source, even when those regions belong to another act.
export function handles(cuts: Piece[], i: number, frames: number) {
  const cut = cuts[i];
  let first = 0,
    last = frames;
  for (const other of cuts) {
    if (other.clipId !== cut.clipId) continue;
    if (other.outFrame <= cut.inFrame) first = Math.max(first, other.outFrame);
    if (other.inFrame >= cut.outFrame) last = Math.min(last, other.inFrame);
  }
  return { before: cut.inFrame - first, after: last - cut.outFrame };
}

export function rollLimits(
  cuts: Piece[],
  i: number,
  frames: number,
): { min: number; max: number; musicPauseLimited?: true } {
  const a = cuts[i],
    b = cuts[i + 1];
  if (!b) return { min: 0, max: 0 };
  const continuous = a.clipId === b.clipId && a.outFrame === b.inFrame;
  const limits = {
    min: -Math.min(
      lengthOf(a) - (a.cutawayPhotoId ? 60 : 15),
      continuous ? Infinity : handles(cuts, i + 1, 0).before,
    ),
    max: Math.min(
      lengthOf(b) - (b.cutawayPhotoId ? 60 : 15),
      continuous ? Infinity : handles(cuts, i, frames).after,
    ),
  };
  if (!continuous || (!a.musicPause && !b.musicPause)) return limits;

  // A roll transfers source frames between these two mix decisions. Compare
  // both pauses over the full recording interval, including their trimmed
  // handles. Stop at the first frame that would gain or lose score silence.
  const seam = a.outFrame;
  const left = pausedSource({ ...a, outFrame: b.outFrame });
  const right = pausedSource({ ...b, inFrame: a.inFrame });
  const edges = new Set([a.inFrame, seam, b.outFrame]);
  for (const span of [left, right]) {
    if (span) {
      edges.add(span.inFrame);
      edges.add(span.outFrame);
    }
  }
  const points = [...edges].sort((a, b) => a - b);
  const quiet = (span: typeof left, frame: number) =>
    !!span && span.inFrame <= frame && frame < span.outFrame;
  const { min, max } = limits;
  for (let j = 1; j < points.length; j++) {
    const from = points[j - 1],
      to = points[j];
    if (quiet(left, from) === quiet(right, from)) continue;
    if (to <= seam) limits.min = Math.max(limits.min, to - seam);
    else limits.max = Math.min(limits.max, from - seam);
  }
  return limits.min !== min || limits.max !== max
    ? { ...limits, musicPauseLimited: true }
    : limits;
}
export function roll(acts: Sequence, i: number, delta: number, frames: number) {
  const cuts = acts.flat(),
    a = cuts[i],
    b = cuts[i + 1];
  const { min, max } = rollLimits(cuts, i, frames);
  if (!Number.isInteger(delta) || !delta || delta < min || delta > max)
    return acts;
  return replaceAt(
    acts,
    i,
    { ...a, outFrame: a.outFrame + delta },
    { ...b, inFrame: b.inFrame + delta },
  );
}
export function slip(acts: Sequence, i: number, delta: number, frames: number) {
  const cuts = acts.flat(),
    c = cuts[i];
  const h = handles(cuts, i, frames);
  if (
    !Number.isInteger(delta) ||
    !delta ||
    delta < -h.before ||
    delta > h.after
  )
    return acts;
  return replaceAt(acts, i, {
    ...c,
    inFrame: c.inFrame + delta,
    outFrame: c.outFrame + delta,
  });
}

export type Suggestion = {
  title: string;
  detail: string;
  at: number;
  acts: Sequence;
  key: string;
};
export function review(
  p: Project,
  acts: Sequence,
  mark: KeptMoment | null | undefined = p.edl?.keptMoment,
) {
  const cuts = acts.flat(),
    catalog = p.catalog!.clips;
  const byId = new Map(catalog.map((c) => [c.clipId, c]));
  const used = new Set(cuts.map((c) => c.clipId));
  const recommendations: Suggestion[] = [];
  const add = (title: string, detail: string, at: number, next: Sequence) => {
    if (next === acts || recommendations.some((r) => r.title === title)) return;
    if (mark && momentAt(next.flat(), mark) < 0) return;
    recommendations.push({
      title,
      detail,
      at,
      acts: next,
      key: title + "-" + at,
    });
  };
  const clipped =
    p.protectVoices && p.mode !== "fixture"
      ? clippedSpeech(acts, p.catalog!)
      : [];
  for (const gap of clipped) {
    if (
      cuts
        .slice(gap.at, gap.last + 1)
        .some((c) => reading(byId.get(c.clipId)!, c)?.tone === "delicate")
    )
      continue;
    if (gap.muted) {
      const muted = new Set(gap.muted.map((i) => cuts[i]));
      const restored = acts.map((act) =>
        act.map((c) => (muted.has(c) ? { ...c, keepOriginalAudio: true } : c)),
      );
      if (!clippedSpeech(restored, p.catalog!).some((g) => g.at === gap.at))
        add(
          "Recuperar la conversación",
          "Activa el sonido de la parte silenciada sin cambiar los cortes ni la música.",
          gap.muted[0],
          restored,
        );
      continue;
    }
    const next = phrase(acts, p.catalog!, gap.at);
    if (next.flat()[gap.at].keepOriginalAudio)
      add(
        "Recuperar la conversación",
        "Reparte el tiempo entre planos para escuchar la frase y su respuesta sin alargar la película.",
        gap.at,
        next,
      );
    else {
      const duration = cuts.reduce((n, c) => n + lengthOf(c), 0);
      const room = editFrameLimit(p) - duration;
      if (room <= 0) continue;
      const extended = phrase(acts, p.catalog!, gap.at, room);
      if (!extended.flat()[gap.at].keepOriginalAudio) continue;
      const total = extended.flat().reduce((n, c) => n + lengthOf(c), 0);
      add(
        "Dar tiempo a la conversación",
        "Escucha la grabación completa de este diálogo sin música. La película pasaría de " +
          (duration / 30).toFixed(1) +
          " a " +
          (total / 30).toFixed(1) +
          " s, sin recortar los demás planos.",
        gap.at,
        extended,
      );
    }
  }
  const unused = catalog
    .filter((c) => !used.has(c.clipId))
    .sort(
      (a, b) =>
        Number(!!cues(b).length) - Number(!!cues(a).length) ||
        (b.visualQuality ?? 0.5) - (a.visualQuality ?? 0.5),
    );
  // Keep existing performances intact. Never turn on a mic from a motion
  // value, an emotion score, a filename or a simulated annotation.
  for (const [i, c] of cuts.entries()) {
    const clip = byId.get(c.clipId)!;
    if (clipped.some((g) => g.at <= i && i <= g.last)) continue;
    const tone = reading(clip, c)?.tone;
    if (tone === "delicate" || tone === "routine") continue;
    const mic = clip.hasAudio && p.mode !== "fixture";
    const length = lengthOf(c);
    const audio = sound(clip);
    const events = [...(mic ? audio : []), ...(clip.moments ?? [])];
    for (const e of events) {
      const hear = mic && audio.includes(e);
      if (inside(e, c)) {
        if (hear && !c.keepOriginalAudio && canUseOriginalAudio(clip, c))
          add(
            "Recuperar el sonido original",
            "Hay voz o risas en esta toma. Escucha el fragmento con la música más baja.",
            i,
            replaceAt(acts, i, { ...c, keepOriginalAudio: true }),
          );
        continue;
      }
      if (!intersects(e, c) || e.outFrame - e.inFrame > length) continue;
      const margin = handles(cuts, i, clip.frames);
      const delta = Math.max(
        -margin.before,
        Math.min(
          margin.after,
          Math.round((e.inFrame + e.outFrame - length) / 2) - c.inFrame,
        ),
      );
      const shifted = {
        ...c,
        inFrame: c.inFrame + delta,
        outFrame: c.outFrame + delta,
      };
      if (
        !inside(e, shifted) ||
        changesCue(clip, c, shifted) ||
        ((c.keepOriginalAudio || hear) && !canUseOriginalAudio(clip, shifted))
      )
        continue;
      add(
        hear ? "Completar la frase o la risa" : "Dejar el gesto entero",
        "Desplaza el fragmento " +
          Math.abs(delta) +
          " fotogramas sin mover el corte." +
          (hear && !c.keepOriginalAudio ? " Activa también su sonido." : ""),
        i,
        replaceAt(acts, i, {
          ...shifted,
          keepOriginalAudio: c.keepOriginalAudio || hear,
        }),
      );
    }
    if (
      i === 0 ||
      c.keepOriginalAudio ||
      cues(clip).some((e) => intersects(e, c))
    )
      continue;
    const before = byId.get(cuts[i - 1].clipId)!;
    if (
      !similar(before, clip) ||
      continuousVideo(cuts[i - 1], c, clip) ||
      (cuts[i + 1] && continuousVideo(c, cuts[i + 1], clip))
    )
      continue;
    const candidate = unused.find(
      (x) =>
        editableFrames(x) >= length &&
        !similar(x, before) &&
        (!cuts[i + 1] || !similar(x, byId.get(cuts[i + 1].clipId)!)),
    );
    if (!candidate) continue;
    const focus = candidate.moments?.find(
      (e) => e.outFrame - e.inFrame <= length,
    );
    const center = focus
      ? (focus.inFrame + focus.outFrame) / 2
      : (candidate.focusFrame ?? candidate.frames / 2);
    const start = Math.max(
      0,
      Math.min(
        editableFrames(candidate) - length,
        Math.round(center - length / 2),
      ),
    );
    const { originalReduction, musicPause, ...previous } = c;
    add(
      "Variar dos planos parecidos",
      "Prueba otra toma del álbum de la misma duración.",
      i,
      replaceAt(acts, i, {
        ...previous,
        clipId: candidate.clipId,
        inFrame: start,
        outFrame: start + length,
        keepOriginalAudio: false,
      }),
    );
  }
  let position = 0;
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i],
      b = cuts[i + 1],
      left = byId.get(a.clipId)!,
      right = byId.get(b.clipId)!;
    position += lengthOf(a);
    if (
      a.clipId === b.clipId ||
      a.keepOriginalAudio ||
      b.keepOriginalAudio ||
      a.muteMusic ||
      b.muteMusic
    )
      continue;
    const proposal = (delta: number) => {
      const changed = roll(acts, i, delta, editableFrames(left));
      if (changed === acts) return;
      const after = changed.flat();
      if (!changesCue(left, a, after[i]) && !changesCue(right, b, after[i + 1]))
        return changed;
    };
    if (i === cuts.length - 2 && lengthOf(b) < 60 && lengthOf(a) > 60) {
      const extra = Math.min(
        18,
        70 - lengthOf(b),
        lengthOf(a) - 50,
        handles(cuts, i + 1, right.frames).before,
      );
      const next = extra >= 9 && proposal(-extra);
      if (next)
        add(
          "Dar aire al final",
          "El último plano gana " +
            (extra / 30).toFixed(1) +
            " s para sostener la despedida.",
          i,
          next,
        );
    }
    const beat = p.grid?.beats
      .filter((x) => Math.abs(x - position) <= 5)
      .sort((x, y) => Math.abs(x - position) - Math.abs(y - position))[0];
    if (beat === undefined || beat === position) continue;
    const delta = beat - position;
    const next = proposal(delta);
    if (next)
      add(
        "Ajustar al pulso",
        "Mueve el cambio de plano " +
          Math.abs(delta) +
          " fotograma" +
          (Math.abs(delta) === 1 ? "" : "s") +
          (delta > 0 ? " más tarde." : " antes."),
        i,
        next,
      );
  }
  if (
    !cuts.some((c) => c.keepOriginalAudio) &&
    p.mode !== "fixture" &&
    !recommendations.length
  ) {
    const candidates = cuts.flatMap((c, i) => {
      const clip = byId.get(c.clipId)!;
      const levels = p.evidence?.[c.clipId]?.levels;
      if (!clip.hasAudio || !levels || lengthOf(c) < 30 || sound(clip).length)
        return [];
      const values = Array.from(
        levels.slice(Math.ceil(c.inFrame / 3), Math.floor(c.outFrame / 3)),
        (x) => parseInt(x, 16),
      );
      // Ignore very quiet beds, sustained full-scale noise and isolated clicks.
      const clear = values.filter((x) => x >= 5 && x <= 13).length;
      if (clear < 6 || values.filter((x) => x > 13).length > values.length / 4)
        return [];
      return [{ c, i, clear }];
    });
    const best = candidates.sort((a, b) => b.clear - a.clear)[0];
    if (best)
      add(
        "Escuchar el ambiente",
        "Hay sonido en esta grabación. Prueba la toma con su audio original antes de decidir.",
        best.i,
        replaceAt(acts, best.i, { ...best.c, keepOriginalAudio: true }),
      );
  }
  return recommendations;
}

// An edit spanning several acts can still be a single camera take.
// A new start is safe only if it keeps every boundary and every mix
// decision, without moving a protected shot or revealing other audio.
export function recordingWindow(
  acts: readonly (readonly Piece[])[],
  clip: Clip,
  kept?: KeptMoment,
) {
  const cuts = acts.flat();
  if (
    kept ||
    clip.photo ||
    clip.hasAudio ||
    !Number.isSafeInteger(clip.frames) ||
    !cuts.length ||
    cuts.some(
      (c, i) =>
        c.clipId !== clip.clipId ||
        c.keepOriginalAudio ||
        c.cutawayPhotoId ||
        !Number.isSafeInteger(c.inFrame) ||
        !Number.isSafeInteger(c.outFrame) ||
        c.inFrame < 0 ||
        c.outFrame <= c.inFrame ||
        c.outFrame > clip.frames ||
        (i > 0 && !continuousVideo(cuts[i - 1], c, clip)),
    )
  )
    return;
  const startFrame = cuts[0].inFrame;
  const durationFrames = cuts.at(-1)!.outFrame - startFrame;
  const lastStartFrame = clip.frames - durationFrames;
  if (lastStartFrame <= 0) return;
  return { startFrame, durationFrames, lastStartFrame };
}

export function shiftRecording(
  acts: Sequence,
  clip: Clip,
  start: number,
  kept?: KeptMoment,
): Sequence | undefined {
  const range = recordingWindow(acts, clip, kept);
  if (
    !range ||
    !Number.isSafeInteger(start) ||
    start < 0 ||
    start > range.lastStartFrame ||
    start === range.startFrame
  )
    return;
  const shift = start - range.startFrame;
  return acts.map((a) =>
    a.map((c) => ({
      ...c,
      inFrame: c.inFrame + shift,
      outFrame: c.outFrame + shift,
    })),
  );
}
