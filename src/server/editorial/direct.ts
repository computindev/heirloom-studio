import { Schema as S } from "effect";
import {
  Edl,
  type Draft,
  type BeatGrid,
  type Catalog,
} from "../../schemas/contracts";
import { compile, hash, validate } from "./bounds";
import { EdlValidationError } from "../effect/services";
export function fit(d: typeof Draft.Type, c: Catalog, rev: number) {
  const raw = compile(d, c, rev, false);
  const cuts = raw.acts.flat();
  const acts = raw.acts.map((a) => a.map((x) => ({ ...x })));
  let diff = c.targetFrames - raw.durationFrames;
  while (diff) {
    const before = diff;
    for (const x of acts.flat()) {
      const limit = Math.min(
        c.clips.find((z) => z.clipId === x.clipId)!.frames,
        ...cuts
          .filter((z) => z.clipId === x.clipId && z.inFrame > x.inFrame)
          .map((z) => z.inFrame),
      );
      if (diff > 0 && x.outFrame < limit) {
        x.outFrame++;
        diff--;
      } else if (diff < 0 && x.outFrame - x.inFrame > 15) {
        x.outFrame--;
        diff++;
      }
      if (!diff) break;
    }
    if (before === diff)
      throw new EdlValidationError({
        reason: "No hay margen para ajustar " + Math.abs(diff) + " frames.",
      });
  }
  return validate(
    S.decodeUnknownSync(Edl)({ ...raw, acts, durationFrames: c.targetFrames }),
    c,
  );
}
export function snapToBeat(e: Edl, g: typeof BeatGrid.Type, c: Catalog) {
  const acts = e.acts.map((a) => a.map((x) => ({ ...x })));
  const cuts = acts.flat(),
    changes = [];
  let time = 0;
  if (
    g.beats.some(
      (f, i) =>
        !Number.isSafeInteger(f) || f < 0 || (i > 0 && f <= g.beats[i - 1]),
    ) ||
    (g.method === "none" && g.beats.length)
  )
    throw new EdlValidationError({
      reason: "Los pulsos deben estar ordenados y sin duplicados.",
    });
  const speech = (id: string, from: number, to: number) => {
    const clip = c.clips.find((x) => x.clipId === id);
    return [
      ...(clip?.voice ?? []),
      ...(clip?.laughter ?? []),
      ...(clip?.transcript ?? []),
    ].some(
      (x) => x.inFrame < Math.max(from, to) && Math.min(from, to) < x.outFrame,
    );
  };
  for (let i = 0; i < cuts.length - 1; i++) {
    const a = cuts[i],
      b = cuts[i + 1];
    time += a.outFrame - a.inFrame;
    const requested = time;
    const protectedMoment = a.muteMusic || b.muteMusic;
    let reason =
      a.locked || b.locked
        ? "Corte bloqueado"
        : protectedMoment
          ? "Pausa protegida"
          : "Sin pulso cercano";
    if (!a.locked && !b.locked && !protectedMoment)
      for (const t of g.beats
        .filter((f) => Math.abs(f - time) <= 3)
        .sort((x, y) => Math.abs(x - time) - Math.abs(y - time) || x - y)) {
        const delta = t - time;
        if (
          delta !== 0 &&
          (speech(a.clipId, a.outFrame, a.outFrame + delta) ||
            speech(b.clipId, b.inFrame, b.inFrame + delta))
        ) {
          reason = "Frase protegida";
          continue;
        }
        a.outFrame += delta;
        b.inFrame += delta;
        try {
          validate({ ...e, acts } as unknown as Edl, c);
          reason =
            delta === 0
              ? "En el pulso"
              : "Ajuste al pulso · " + (delta > 0 ? "+" : "") + delta + " f";
          time = t;
          break;
        } catch (error) {
          reason = "Sin margen de ajuste";
          a.outFrame -= delta;
          b.inFrame -= delta;
          if (!(error instanceof EdlValidationError)) throw error;
        }
      }
    changes.push({ cutId: a.cutId, requested, actual: time, reason });
  }
  return {
    changes,
    edl: validate(
      S.decodeUnknownSync(Edl)({ ...e, acts, beatsHash: hash(g) }),
      c,
    ),
  };
}
