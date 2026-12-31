import { lengthOf, similar, type Sequence } from "../../arrange";
import type { Catalog } from "../../schemas/contracts";
import { cutawayWindow } from "../../cutaway";
import { replaceAt } from "../../cutting";

// A suggestion can only cover the picture. Timing, commentary, music, order
// and existing choices are stable. Folder proximity is a clue, never identity.
export function addPhotographs(
  acts: Sequence,
  catalog: Catalog,
  preferred: number,
  single: boolean,
) {
  const cuts = acts.flat();
  const index = new Map(catalog.clips.map((c, i) => [c.clipId, i]));
  const byId = new Map(catalog.clips.map((c) => [c.clipId, c]));
  const used = new Set(cuts.flatMap((c) => [c.clipId, c.cutawayPhotoId]));
  const images = catalog.clips.filter(
    (c) => c.photo && !c.hasAudio && c.frames >= 30,
  );
  const eligible = cuts
    .map((c, i) => ({ c, i, source: byId.get(c.clipId)! }))
    .filter(
      ({ c, i, source }) =>
        (!single || i === preferred) &&
        !c.cutawayPhotoId &&
        c.keepOriginalAudio &&
        !source.photo &&
        lengthOf(c) >= 60 &&
        !source.moments?.some(
          (m) => m.inFrame < c.outFrame && m.outFrame > c.inFrame,
        ),
    );
  const added: number[] = [];
  while (eligible.length && added.length < (single ? 1 : 3)) {
    // Prefer the named scene, then leave a gap between illustrations.
    const distance = (i: number) =>
      Math.min(...added.map((a) => Math.abs(i - a)));
    eligible.sort((a, b) =>
      !added.length
        ? Number(b.i === preferred) - Number(a.i === preferred) ||
          Number(!!b.c.muteMusic) - Number(!!a.c.muteMusic) ||
          lengthOf(b.c) - lengthOf(a.c)
        : distance(b.i) - distance(a.i),
    );
    const { c, i } = eligible.shift()!;
    if (cuts.length > 5 && distance(i) < 2) continue;
    const gap = (id: string) => Math.abs(index.get(id)! - index.get(c.clipId)!);
    const image = images
      .filter(
        (candidate) =>
          !used.has(candidate.clipId) &&
          !images.some((p) => used.has(p.clipId) && similar(p, candidate)),
      )
      .sort((a, b) => gap(a.clipId) - gap(b.clipId))[0];
    if (!image) break;
    const proposed = { ...c, cutawayPhotoId: image.clipId };
    if (!cutawayWindow(proposed, image.frames)) continue;
    acts = replaceAt(acts, i, proposed);
    used.add(image.clipId);
    added.push(i);
  }
  return { acts, added };
}
