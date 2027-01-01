import { foldClipText, previewNeedsReview } from "./clip-search";
import { exchanges, interpretSpanish, sensitiveAudio } from "./dialogue";
import type { Catalog } from "./schemas/contracts";

type Clip = Catalog["clips"][number];

export const markLimits = { minFrames: 6, maxFrames: 900, words: 140 };

// The owner can supply missing words even when local speech detection failed.
// A manual association may never be used to bypass protected audio.
export function canMarkRange(clip: Clip, inFrame: number, outFrame: number) {
  return (
    !!clip.hasAudio &&
    !clip.photo &&
    !clip.reservedVoice?.length &&
    Number.isSafeInteger(inFrame) &&
    inFrame >= 0 &&
    Number.isSafeInteger(outFrame) &&
    outFrame <= clip.frames &&
    outFrame - inFrame >= markLimits.minFrames &&
    outFrame - inFrame <= markLimits.maxFrames &&
    !previewNeedsReview(clip, inFrame, outFrame) &&
    !exchanges(clip).some(
      (e) =>
        e.inFrame < outFrame && inFrame < e.outFrame && sensitiveAudio(clip, e),
    )
  );
}

export function safeMarkWords(text: string) {
  return (
    text.length <= markLimits.words &&
    !!foldClipText(text) &&
    !/[\p{Cc}\p{Zl}\p{Zp}]/u.test(text) &&
    interpretSpanish(text) !== "delicate"
  );
}
