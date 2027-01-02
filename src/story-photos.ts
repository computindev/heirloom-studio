import { similar } from "./arrange";
import { editableFrames } from "./photo-time";
import type { Catalog, Edl } from "./schemas/contracts";

type Clip = Catalog["clips"][number];
export type PhotoChoice = { cutId: string; clipId: string };

function comparable(clip: Clip) {
  return (
    clip.photo &&
    !clip.hasAudio &&
    /^[a-f0-9]{216}$/i.test(clip.signature ?? "")
  );
}

export function similarPhotos(a: Clip, b: Clip) {
  return comparable(a) && comparable(b) && similar(a, b);
}

// Compare against the offered story, never against an earlier replacement.
// A still over a microphone already has a place in this film.
export function storyPhotoGroups(edl: Edl, catalog: Catalog) {
  const cuts = edl.acts.flat();
  const byId = new Map(catalog.clips.map((c) => [c.clipId, c]));
  const used = new Set(
    cuts.flatMap((c) => [
      byId.get(c.clipId)?.sourceHash,
      c.cutawayPhotoId && byId.get(c.cutawayPhotoId)?.sourceHash,
    ]),
  );
  const free = catalog.clips.filter(
    (c) => comparable(c) && !used.has(c.sourceHash),
  );
  return cuts.flatMap((cut, index) => {
    const original = byId.get(cut.clipId);
    if (
      !original ||
      !comparable(original) ||
      cut.locked ||
      edl.keptMoment?.clipId === cut.clipId
    )
      return [];
    const matches = free.filter(
      (c) => editableFrames(c) >= cut.outFrame && similar(c, original),
    );
    return matches.length
      ? [{ index, cutId: cut.cutId, photos: [original, ...matches] }]
      : [];
  });
}

export function storyWithPhotos(
  edl: Edl,
  groups: ReturnType<typeof storyPhotoGroups>,
  choices: readonly PhotoChoice[],
) {
  if (!choices.length) return edl;
  const replacements = new Map<string, string>();
  const taken = new Set<string>();
  for (const { cutId, clipId } of choices) {
    const photo = groups
      .find((g) => g.cutId === cutId)
      ?.photos.find((c, i) => i > 0 && c.clipId === clipId);
    if (!photo || replacements.has(cutId) || taken.has(photo.sourceHash))
      throw Error("Elige una foto parecida que no esté ya en la historia.");
    replacements.set(cutId, clipId);
    taken.add(photo.sourceHash);
  }
  const replace = (cut: Edl["acts"][number][number]) => {
    const clipId = replacements.get(cut.cutId);
    return clipId ? { ...cut, clipId } : cut;
  };
  const acts = edl.acts.map(
    ([first, ...rest]) => [replace(first), ...rest.map(replace)] as const,
  );
  return { ...edl, acts };
}
