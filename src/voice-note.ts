export const voiceSilence = "heirloom-voice-note-silence";
export const voiceLimit = 32 * 1024 * 1024;
export const voicePhotos = /\.(jpe?g|png|webp)$/i;
export const memoOriginalName = /^[a-f0-9]{64}\.(wav|mp3|m4a)$/;
export const voiceAudio = /\.(wav|mp3|m4a)$/i;

// Both the picture preparation and the first edit use these half-open ranges.
export function voiceRanges(frames: number, photos: number) {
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
  return Array.from({ length: photos }, (_, i) => ({
    inFrame: Math.floor((i * frames) / photos),
    outFrame: Math.floor(((i + 1) * frames) / photos),
  }));
}
