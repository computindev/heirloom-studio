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
