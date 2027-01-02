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

// File transfers must resolve one unambiguous, still eligible local recording.
export function phraseClip(
  project: import("./schemas/commands").Project,
  mark: { sourceHash: string; inFrame: number; outFrame: number },
) {
  const clips = project.catalog?.clips;
  if (
    !clips ||
    project.catalog?.projectId !== project.id ||
    project.mode === "fixture"
  )
    return;
  const number = clips.findIndex((c) => c.sourceHash === mark.sourceHash) + 1;
  const clip = clips[number - 1];
  if (
    clip &&
    clips.findLastIndex((c) => c.sourceHash === mark.sourceHash) ===
      number - 1 &&
    !Object.hasOwn(project.indexErrors ?? {}, clip.clipId) &&
    project.evidence?.[clip.clipId]?.provider !== "fixture" &&
    canMarkRange(clip, mark.inFrame, mark.outFrame)
  )
    return { number, clip };
}
