import { photoWindow } from "./cutaway";

export const voiceSilence = "heirloom-voice-note-silence";
export const voiceLimit = 32 * 1024 * 1024;
export const voicePhotos = /\.(jpe?g|png|webp)$/i;
export const memoOriginalName = /^[a-f0-9]{64}\.(wav|mp3|m4a)$/;
export const voiceAudio = /\.(wav|mp3|m4a)$/i;

// Both the picture preparation and the first edit use these half-open ranges.
export function voiceRanges(
  frames: number,
  photos: number,
  cuts?: readonly number[],
) {
  if (
    !Number.isInteger(photos) ||
    photos < 3 ||
    photos > 5 ||
    !Number.isInteger(frames) ||
    frames < photos * 60 ||
    frames > 1800
  )
    throw Error(
      "Elige entre 3 y 5 fotos y una grabación de hasta 60 s, con al menos 2 s por foto.",
    );
  const changes =
    cuts ??
    Array.from({ length: photos - 1 }, (_, i) =>
      Math.floor(((i + 1) * frames) / photos),
    );
  const bounds = [0, ...changes, frames];
  if (
    changes.length !== photos - 1 ||
    bounds.some(
      (end, i) => i > 0 && (!Number.isInteger(end) || end - bounds[i - 1] < 60),
    )
  )
    throw Error(
      "Revisa los cambios de foto. Cada foto necesita al menos 2 s dentro de la grabación.",
    );
  return changes.concat(frames).map((outFrame, i) => ({
    inFrame: bounds[i],
    outFrame,
  }));
}

// The photo number is what the family sees (1–5). Cells read like a page
// from the top left (0) through the bottom right (8).
export type PhotoDetail = { photo: number; cell: number };

export function readDetail(value: unknown, photos: number): PhotoDetail {
  const choice = value as PhotoDetail;
  if (
    !choice ||
    typeof choice !== "object" ||
    Object.keys(choice).length !== 2 ||
    !Number.isInteger(choice.photo) ||
    choice.photo < 1 ||
    choice.photo > photos ||
    !Number.isInteger(choice.cell) ||
    choice.cell < 0 ||
    choice.cell > 8
  )
    throw Error("Elige la foto y el detalle que quieres mostrar.");
  return { photo: choice.photo, cell: choice.cell };
}

export function detailTiming(
  choice: PhotoDetail,
  frames: number,
  photos: number,
  cuts?: readonly number[],
) {
  const range = voiceRanges(frames, photos, cuts)[
    readDetail(choice, photos).photo - 1
  ];
  const window = photoWindow(range.outFrame - range.inFrame)!;
  return {
    start: range.inFrame + window.start,
    end: range.inFrame + window.end,
  };
}

// Nine anchors with room around the subject. The reviewed rectangle, CSS
// zoom origin and exact-pixel decoder all use this normalized position.
export const detailZoom = 2.5;
export function detailView(cell: number) {
  const x = (cell % 3) / 2,
    y = Math.floor(cell / 3) / 2;
  const size = 1 / detailZoom;
  return { x, y, size, left: x * (1 - size), top: y * (1 - size) };
}
export const detailLabel = (choice: PhotoDetail) =>
  "Detalle de la foto " + choice.photo;
