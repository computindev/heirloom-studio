import { EditRequestError } from "../../edit-request-error";
import { lengthOf, similar, type Piece, type Sequence } from "../../arrange";
import type { Catalog, KeptMoment } from "../../schemas/contracts";
import { canIllustrate, cutawayWindow } from "../../cutaway";
import { replaceAt } from "../../cutting";

type Clip = Catalog["clips"][number];

export function selectedImage(
  acts: Sequence,
  catalog: Catalog,
  index: number,
  number: number,
) {
  const c = acts.flat()[index];
  const source = catalog.clips.find((x) => x.clipId === c.clipId)!;
  const image = catalog.clips[number - 1];
  if (
    !Number.isInteger(number) ||
    !image?.photo ||
    image.hasAudio ||
    image.frames < 30
  )
    throw new EditRequestError(
      "No encuentro esa foto. Usa el número que aparece en el álbum.",
    );
  if (!c.keepOriginalAudio || source.photo || lengthOf(c) < 60)
    throw new EditRequestError(
      "Elige una grabación de al menos dos segundos con el sonido original activo.",
    );
  if (!canIllustrate(c, source))
    throw new EditRequestError(
      "Hay un gesto o una risa en esta toma. Prefiero mantener la grabación a la vista.",
      "revise_request",
      "No puedo cubrir este tramo. Elige otra toma para la foto.",
    );
  return replaceAt(acts, index, { ...c, cutawayPhotoId: image.clipId });
}

// Keep the total frame budget and both boundaries of the sequence fixed.
// Allocate longer holds for the first and last image. Interleave details
// and pauses between them. No image is shorter than 2.4 s or over four.
function retime(pieces: Piece[], budget: number) {
  const free = budget - pieces.length * 72;
  if (free < 0 || free > pieces.length * 48) return;
  const weights = pieces.map((_, i) =>
    i === 0
      ? 1.55
      : i === pieces.length - 1
        ? 1.85
        : [0.52, 1.18, 0.73, 1.32, 0.92][(i - 1) % 5],
  );
  // Redistribute excess when an image reaches the four-second source limit.
  const lengths = pieces.map(() => 72);
  let left = free;
  while (left > 0) {
    const total = weights.reduce(
      (sum, w, i) => sum + (lengths[i] < 120 ? w : 0),
      0,
    );
    if (!total) return;
    let active = total;
    for (let i = 0; i < pieces.length && left; i++) {
      if (lengths[i] >= 120) continue;
      const n = Math.min(
        120 - lengths[i],
        left,
        Math.round((left * weights[i]) / active),
      );
      lengths[i] += n;
      left -= n;
      active -= weights[i];
    }
  }
  return pieces.map((c, i) => ({ ...c, outFrame: lengths[i] }));
}

// Repace only uniform, untrimmed runs within one act. An arbitrary hand cut,
// a silent section, a reserved moment or a change of act breaks the run.
function series(
  acts: Sequence,
  catalog: Catalog,
  used: Set<string | undefined>,
  available: (x: Clip) => boolean,
  protectedCut: (piece: Piece) => boolean,
) {
  const pos = new Map(catalog.clips.map((c, i) => [c.clipId, i]));
  const at = (c: Piece) => pos.get(c.clipId)!;
  const plain = (c: Piece) => {
    const x = catalog.clips[at(c)];
    return (
      !protectedCut(c) &&
      x.photo &&
      !x.hasAudio &&
      !c.keepOriginalAudio &&
      !c.muteMusic &&
      !c.cutawayPhotoId &&
      !x.moments?.length &&
      x.frames === 120 &&
      c.inFrame === 0 &&
      c.outFrame === 120
    );
  };
  const runs: { act: number; from: number; length: number }[] = [];
  for (const [index, act] of acts.entries()) {
    for (let from = 0; from < act.length;) {
      if (!plain(act[from])) {
        from++;
        continue;
      }
      let end = from + 1;
      while (end < act.length && plain(act[end])) end++;
      if (end - from >= 4) runs.push({ act: index, from, length: end - from });
      from = end;
    }
  }
  for (const { act, from, length } of runs.sort(
    (a, b) => b.length - a.length,
  )) {
    const row = acts[act].slice(from, from + length);
    const slots = row
      .slice(1)
      .map((next, i) => ({ left: at(row[i]), right: at(next), i: i + 1 }))
      .filter((s) => s.right > s.left + 1);
    const images = catalog.clips.filter(
      (c) => c.photo && !c.hasAudio && c.frames === 120 && available(c),
    );
    const picks = new Map<number, Clip>();
    for (const t of length >= 7 ? [0.32, 0.74] : [0.5]) {
      const ordered = [...slots].sort(
        (a, b) => Math.abs(a.i - t * length) - Math.abs(b.i - t * length),
      );
      for (const { left, right, i } of ordered) {
        if ([...picks.keys()].some((k) => Math.abs(k - i) < 2)) continue;
        const image = images.find(
          (c) =>
            pos.get(c.clipId)! > left &&
            pos.get(c.clipId)! < right &&
            available(c),
        );
        if (!image) continue;
        picks.set(i, image);
        used.add(image.clipId);
        break;
      }
    }
    if (!picks.size) continue;
    const sequence = row.flatMap((c, i) => {
      const image = picks.get(i);
      return image
        ? [
            {
              clipId: image.clipId,
              inFrame: 0,
              outFrame: 120,
              keepOriginalAudio: false,
            },
            c,
          ]
        : [c];
    });
    const timed = retime(sequence, length * 120)!;
    const next = acts.map((a) => [...a]);
    next[act].splice(from, length, ...timed);
    return { acts: next, inserted: picks.size, act: act + 1 };
  }
  return { acts, inserted: 0, act: 0 };
}

// Folder proximity is a clue, never identity. No new microphones, reordered
// recordings, changes to existing illustrations or shifts in voice timing.
export function addPhotographs(
  acts: Sequence,
  catalog: Catalog,
  preferred: number,
  single: boolean,
  seriesOnly = false,
  uncovered: readonly Pick<Piece, "clipId" | "inFrame" | "outFrame">[] = [],
  acceptWindow?: (cut: Piece, image: Clip) => boolean,
  mark?: KeptMoment,
) {
  const cuts = acts.flat();
  const index = new Map(catalog.clips.map((c, i) => [c.clipId, i]));
  const byId = new Map(catalog.clips.map((c) => [c.clipId, c]));
  const used = new Set(cuts.flatMap((c) => [c.clipId, c.cutawayPhotoId]));
  const images = catalog.clips.filter(
    (c) => c.photo && !c.hasAudio && c.frames >= 30,
  );
  const available = (x: Clip) =>
    !used.has(x.clipId) &&
    !images.some(
      (p) =>
        used.has(p.clipId) && (x.sourceHash === p.sourceHash || similar(x, p)),
    );
  const protectedCut = (piece: Piece) =>
    mark?.clipId === piece.clipId &&
    piece.inFrame < mark.outFrame &&
    mark.inFrame < piece.outFrame;
  const runs = single
    ? { acts, inserted: 0, act: 0 }
    : series(acts, catalog, used, available, protectedCut);
  if (seriesOnly) return { ...runs, added: [] };
  acts = runs.acts;
  const sequence = acts.flat();
  const candidates = sequence
    .map((c, i) => ({ c, i, source: byId.get(c.clipId)! }))
    .filter(
      ({ c, i, source }) =>
        (!single || i === preferred) &&
        !protectedCut(c) &&
        (single || sequence.length <= 6 || i < sequence.length - 2) &&
        !c.cutawayPhotoId &&
        (single ||
          !uncovered.some(
            (r) =>
              r.clipId === c.clipId &&
              r.inFrame < c.outFrame &&
              r.outFrame > c.inFrame,
          )) &&
        canIllustrate(c, source),
    );
  const added: number[] = [];
  const occupied = sequence.flatMap((c, i) => (c.cutawayPhotoId ? [i] : []));
  while (candidates.length && added.length < (single ? 1 : 3 - runs.inserted)) {
    const distance = (i: number) =>
      Math.min(sequence.length, ...occupied.map((a) => Math.abs(i - a)));
    const preference = (i: number) => sequence[i] === cuts[preferred];
    candidates.sort(
      (a, b) =>
        Number(preference(b.i)) - Number(preference(a.i)) ||
        distance(b.i) - distance(a.i) ||
        Number(!!b.c.muteMusic) - Number(!!a.c.muteMusic) ||
        lengthOf(b.c) - lengthOf(a.c),
    );
    const { c, i } = candidates.shift()!;
    if (!single && sequence.length > 5 && distance(i) < 2) continue;
    const gap = (id: string) => Math.abs(index.get(id)! - index.get(c.clipId)!);
    const image = images
      .filter(
        (image) =>
          available(image) &&
          (!acceptWindow ||
            acceptWindow({ ...c, cutawayPhotoId: image.clipId }, image)),
      )
      .sort((a, b) => gap(a.clipId) - gap(b.clipId))[0];
    if (!image) break;
    const proposed = { ...c, cutawayPhotoId: image.clipId };
    if (!cutawayWindow(proposed, image.frames)) continue;
    acts = replaceAt(acts, i, proposed);
    used.add(image.clipId);
    added.push(i);
    occupied.push(i);
  }
  return { ...runs, acts, added };
}
