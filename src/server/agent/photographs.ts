import { EditRequestError } from "../../edit-request-error";
import { lengthOf, similar, type Piece, type Sequence } from "../../arrange";
import type { Catalog, KeptMoment } from "../../schemas/contracts";
import { canIllustrate, cutawayWindow } from "../../cutaway";
import { replaceAt } from "../../cutting";
import { exchanges } from "../../dialogue";

type Clip = Catalog["clips"][number];
const readableFrames = 72;

// The local index measures brightness in 36 regions at three source times.
// This ranks picture transitions. It provides no evidence about who is there.
function pictureSample(clip: Clip, frame = clip.frames / 2) {
  const { signature } = clip;
  if (!signature || !/^[0-9a-f]{216}$/i.test(signature)) return;
  const fraction = frame / clip.frames;
  const offset = fraction < 0.325 ? 0 : fraction > 0.675 ? 144 : 72;
  return Buffer.from(signature.slice(offset, offset + 72), "hex");
}

function pictureDistance(left?: Buffer, right?: Buffer) {
  if (!left || !right) return undefined;
  let delta = 0;
  for (let i = 0; i < left.length; i++) delta += Math.abs(left[i] - right[i]);
  return delta / left.length;
}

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
  const free = budget - pieces.length * readableFrames;
  if (free < 0 || free > pieces.length * 48) return;
  const weights = pieces.map((_, i) =>
    i === 0
      ? 1.55
      : i === pieces.length - 1
        ? 1.85
        : [0.52, 1.18, 0.73, 1.32, 0.92][(i - 1) % 5],
  );
  // Redistribute excess when an image reaches the four-second source limit.
  const lengths = pieces.map(() => readableFrames);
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
  seriesOnly: boolean,
  samples: Map<string, Buffer | undefined>,
) {
  const pos = new Map(catalog.clips.map((c, i) => [c.clipId, i]));
  const at = (c: Piece) => pos.get(c.clipId)!;
  const opening = acts[0]?.[0];
  const closing = acts.at(-1)?.at(-1);
  const plain = (c: Piece) => {
    const x = catalog.clips[at(c)];
    return (
      !protectedCut(c) &&
      (seriesOnly || (c !== opening && c !== closing)) &&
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
      if (end - from >= (seriesOnly ? 4 : 2))
        runs.push({ act: index, from, length: end - from });
      from = end;
    }
  }
  function between(left: number, right: number) {
    const before = samples.get(catalog.clips[left].clipId);
    const after = samples.get(catalog.clips[right].clipId);
    const originalJump = pictureDistance(before, after);
    let best: Clip | undefined;
    let bestScore = Infinity;
    for (const c of catalog.clips.slice(left + 1, right)) {
      if (!c.photo || c.hasAudio || c.frames !== 120 || !available(c)) continue;
      const sample = samples.get(c.clipId);
      const start = pictureDistance(before, sample);
      const end = pictureDistance(sample, after);
      let score = Infinity;
      if (
        start !== undefined &&
        end !== undefined &&
        originalJump !== undefined
      ) {
        // Avoid another near-identical view or a larger brightness jump.
        if (
          !seriesOnly &&
          (Math.min(start, end) < 0.75 || Math.max(start, end) > originalJump)
        )
          continue;
        score = start + end;
      }
      if (!best || score < bestScore) {
        best = c;
        bestScore = score;
      }
    }
    return best;
  }
  const insertions: {
    act: number;
    from: number;
    length: number;
    timed: Piece[];
    photos: number[];
  }[] = [];
  let inserted = 0;
  for (const { act, from, length } of runs.sort(
    (a, b) => b.length - a.length,
  )) {
    const row = acts[act].slice(from, from + length);
    const slots = row
      .slice(1)
      .map((next, i) => ({ left: at(row[i]), right: at(next), i: i + 1 }))
      .filter((s) => s.right > s.left + 1);
    const picks = new Map<number, Clip>();
    for (const t of length >= 7 ? [0.32, 0.74] : [0.5]) {
      const ordered = [...slots].sort(
        (a, b) => Math.abs(a.i - t * length) - Math.abs(b.i - t * length),
      );
      if (inserted + picks.size >= 3) break;
      for (const { left, right, i } of ordered) {
        if ([...picks.keys()].some((k) => Math.abs(k - i) < 2)) continue;
        const image = between(left, right);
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
    insertions.push({
      act: act + 1,
      from,
      length,
      timed,
      photos: [...picks.values()].map((c) => pos.get(c.clipId)! + 1),
    });
    inserted += picks.size;
    if (seriesOnly || inserted >= 3) break;
  }
  insertions.sort((a, b) => a.act - b.act || a.from - b.from);
  const next = acts.map((act) => [...act]);
  for (const { act, from, length, timed } of [...insertions].reverse())
    next[act - 1].splice(from, length, ...timed);
  return { acts: next, insertions };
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
  const samples = new Map(
    (single ? [] : images).map((c) => [c.clipId, pictureSample(c)]),
  );
  const runs = single
    ? { acts, insertions: [] }
    : series(acts, catalog, used, available, protectedCut, seriesOnly, samples);
  if (seriesOnly || runs.insertions.length) return { ...runs, added: [] };
  const sequence = cuts;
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
        (single ||
          (!c.muteMusic &&
            lengthOf(c) >= readableFrames * 2 &&
            !exchanges(source).some(
              (cue) => cue.inFrame < c.outFrame && c.inFrame < cue.outFrame,
            ))) &&
        canIllustrate(c, source),
    );
  const added: number[] = [];
  const occupied = sequence.flatMap((c, i) => (c.cutawayPhotoId ? [i] : []));
  let remaining = images.filter(
    (image) => (single || image.frames >= readableFrames) && available(image),
  );
  while (
    remaining.length &&
    candidates.length &&
    added.length < (single ? 1 : 3)
  ) {
    const distance = (i: number) =>
      Math.min(sequence.length, ...occupied.map((a) => Math.abs(i - a)));
    candidates.sort(
      (a, b) =>
        Number(b.i === preferred) - Number(a.i === preferred) ||
        distance(b.i) - distance(a.i) ||
        lengthOf(b.c) - lengthOf(a.c),
    );
    const { c, i, source } = candidates.shift()!;
    if (!single && sequence.length > 5 && distance(i) < 2) continue;
    const gap = (id: string) => Math.abs(index.get(id)! - index.get(c.clipId)!);
    const sample = single
      ? undefined
      : pictureSample(source, (c.inFrame + c.outFrame) / 2);
    const eligible = remaining
      .filter(
        (image) =>
          !acceptWindow ||
          acceptWindow({ ...c, cutawayPhotoId: image.clipId }, image),
      )
      .sort((a, b) => gap(a.clipId) - gap(b.clipId));
    // Compare the nearby album photos. A similar brightness pattern in a
    // distant part of the album is a weak reason to interrupt a recording.
    const image = single
      ? eligible[0]
      : eligible
          .slice(0, 6)
          .map((photo) => ({
            photo,
            distance: pictureDistance(sample, samples.get(photo.clipId)),
          }))
          // Two quantization steps are about 32 brightness levels per region.
          .filter(({ distance }) => distance === undefined || distance <= 2)
          .sort(
            (a, b) =>
              (a.distance ?? Number.MAX_SAFE_INTEGER) -
              (b.distance ?? Number.MAX_SAFE_INTEGER),
          )[0]?.photo;
    if (!image) continue;
    const proposed = { ...c, cutawayPhotoId: image.clipId };
    if (!cutawayWindow(proposed, image.frames)) continue;
    acts = replaceAt(acts, i, proposed);
    remaining = remaining.filter(
      (other) =>
        other.sourceHash !== image.sourceHash && !similar(other, image),
    );
    added.push(i);
    occupied.push(i);
  }
  return { ...runs, acts, added };
}
