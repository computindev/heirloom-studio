import type { Piece } from "./arrange";
import type { Catalog } from "./schemas/contracts";
import type { Edl, RenderPlan } from "./schemas/contracts";
import { laughterEvents } from "./dialogue";

type Cut = Edl["acts"][number][number];

// Relative, half-open offsets at 30 fps. Leave the speaker on screen for at
// least half the recording, with the extra frame at the end of an odd split.
export function cutawayWindow(
  cut: Pick<Cut, "inFrame" | "outFrame" | "cutawayPhotoId">,
  photoFrames = 120,
) {
  return cut.cutawayPhotoId
    ? photoWindow(cut.outFrame - cut.inFrame, photoFrames)
    : null;
}

export function photoWindow(length: number, photoFrames = 120) {
  if (length < 60 || photoFrames < 30) return null;
  const duration = Math.min(Math.floor(length / 2), photoFrames, 120);
  const start = Math.floor((length - duration) / 2);
  return { start, end: start + duration };
}

// The original cuts remain the sole timeline for sound, captions and edits.
// Picture segments retain their parent cut ID so QA can point back to the edit.
export function pictureCuts(
  cuts: readonly Cut[],
  sources: RenderPlan["sources"],
) {
  const media = new Map(sources.map((x) => [x.clipId, x]));
  return cuts.flatMap((cut) => {
    const { cutId, clipId, inFrame, outFrame, cutawayPhotoId } = cut;
    const source = media.get(clipId);
    if (!source) throw Error("Falta el vídeo o la foto de una toma.");
    const base = {
      cutId,
      clipId,
      sourceId: source.sourceId,
      inFrame,
      outFrame,
    };
    if (!cutawayPhotoId) return [base];
    const photo = media.get(cutawayPhotoId);
    if (!photo?.photoFrames)
      throw Error("Falta la foto sobre la voz original.");
    const window = cutawayWindow(cut, photo.photoFrames);
    if (!window) throw Error("No hay tiempo para mostrar la foto.");
    return [
      { ...base, outFrame: inFrame + window.start },
      {
        cutId,
        clipId: photo.clipId,
        sourceId: photo.sourceId,
        inFrame: 0,
        outFrame: window.end - window.start,
      },
      { ...base, inFrame: inFrame + window.end },
    ];
  });
}

// One catalog number across manual editing, conversation and agent tools.
export function albumPhotos(catalog: Catalog) {
  return catalog.clips.flatMap((c, i) =>
    c.photo && !c.hasAudio && c.frames >= 30 ? [{ c, index: i + 1 }] : [],
  );
}

// Never cover a marked gesture or a reaction. The soundtrack must already
// be live and the speaker stays visible before and after each illustration.
export function canIllustrate(c: Piece, source: Catalog["clips"][number]) {
  return (
    c.keepOriginalAudio &&
    !source.photo &&
    c.outFrame - c.inFrame >= 60 &&
    ![
      ...(source.moments ?? []),
      ...(source.laughter ?? []),
      ...(source.reservedVoice ?? []),
      ...laughterEvents(source),
      // Covering a speaker is optional. Err on the side of keeping the source
      // visible even when words about laughter are too weak to select it.
      ...(source.transcript ?? []).filter((line) =>
        /\b(?:laugh(?:s|ing|ter)?|risas?|se r[ií]en?|carcajadas?)\b/i.test(
          line.text,
        ),
      ),
    ].some((m) => m.inFrame < c.outFrame && m.outFrame > c.inFrame)
  );
}
