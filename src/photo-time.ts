import type { Catalog } from "./schemas/contracts";

export const longPhotoFrames = 180;

// Only the photo index with a one-frame lossless master can hold an image
// beyond its lightweight proxy. Keep the catalog and earlier edits intact.
export function editableFrames(clip: Catalog["clips"][number]) {
  return clip.photo &&
    !clip.hasAudio &&
    clip.frames === 120 &&
    clip.proxyId === clip.clipId + "-6.mp4"
    ? longPhotoFrames
    : clip.frames;
}
