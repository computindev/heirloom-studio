import { similarPhotos } from "./story-photos";
import { lengthOf } from "./arrange";
import { replaceAt } from "./cutting";
import { checkedDraft, type DraftEdit } from "./draft";
import { momentAt, validMoment } from "./kept-moment";
import { editableFrames } from "./photo-time";
import type { Project } from "./schemas/commands";
import type { Catalog } from "./schemas/contracts";

type Clip = Catalog["clips"][number];

export function draftPhotoChoices(
  p: Project,
  edit: Pick<DraftEdit, "acts" | "keptMoment">,
  at: number,
): Clip[] {
  const catalog = p.catalog;
  if (!catalog || catalog.projectId !== p.id || p.edl?.revision !== p.revision)
    return [];
  const cuts = edit.acts.flat();
  const cut = cuts[at];
  if (!cut || cut.keepOriginalAudio || cut.cutawayPhotoId || cut.musicPause)
    return [];
  const before = cuts[at - 1],
    after = cuts[at + 1];
  // A hold can cross a technical act boundary. Changing a single piece
  // would introduce a picture cut where the owner saw one continuous still.
  if (
    (before?.clipId === cut.clipId && before.outFrame === cut.inFrame) ||
    (after?.clipId === cut.clipId && cut.outFrame === after.inFrame)
  )
    return [];
  const byId = new Map(catalog.clips.map((c) => [c.clipId, c]));
  const source = byId.get(cut.clipId);
  const available = (c: Clip) =>
    c.photo &&
    !c.hasAudio &&
    c.keyframeIds[0] &&
    !Object.hasOwn(p.indexErrors ?? {}, c.clipId) &&
    editableFrames(c) >= cut.outFrame;
  if (!source || !available(source)) return [];
  const mark = edit.keptMoment;
  if (
    mark &&
    (!validMoment(mark, catalog) ||
      momentAt(cuts, mark) < 0 ||
      (mark.clipId === cut.clipId &&
        mark.inFrame < cut.outFrame &&
        cut.inFrame < mark.outFrame))
  )
    return [];
  const used = new Set(
    cuts.flatMap((c) => [
      byId.get(c.clipId)?.sourceHash,
      c.cutawayPhotoId && byId.get(c.cutawayPhotoId)?.sourceHash,
    ]),
  );
  const near: Clip[] = [],
    other: Clip[] = [];
  for (const photo of catalog.clips) {
    if (!available(photo) || used.has(photo.sourceHash)) continue;
    used.add(photo.sourceHash);
    (similarPhotos(source, photo) ? near : other).push(photo);
  }
  return [...near, ...other];
}

export function replaceDraftPhoto(
  p: Project,
  edit: Pick<DraftEdit, "acts" | "keptMoment" | "finish" | "closingReview">,
  at: number,
  choice: Clip,
) {
  const photo = draftPhotoChoices(p, edit, at).find(
    (c) =>
      c.clipId === choice.clipId &&
      c.sourceHash === choice.sourceHash &&
      c.keyframeIds[0] === choice.keyframeIds[0] &&
      c.proxyId === choice.proxyId,
  );
  if (!photo) return;
  const cuts = edit.acts.flat();
  const acts = replaceAt(edit.acts, at, { ...cuts[at], clipId: photo.clipId });
  const mark = edit.keptMoment;
  if (mark && momentAt(acts.flat(), mark) < 0) return;
  if (
    checkedDraft(p, {
      revision: p.revision,
      ...(edit.closingReview && { closingReview: edit.closingReview }),
      catalogHash: p.edl!.catalogHash,
      durationFrames: cuts.reduce((n, c) => n + lengthOf(c), 0),
      acts,
      keptMoment: mark ?? null,
      finish: edit.finish,
    })
  )
    return acts;
}
