import type { Catalog, Edl } from "./schemas/contracts";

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

// Feed the local recipe planner a view of still capacity only when needed.
// This view must never replace or re-hash the saved physical catalog.
export function planningClips(clips: Catalog["clips"], edl: Edl) {
  const extended = edl.acts.flat().some((cut) => {
    const clip = clips.find((c) => c.clipId === cut.clipId);
    return clip && clip.photo && cut.outFrame > clip.frames;
  });
  return extended
    ? clips.map((clip) =>
        editableFrames(clip) > clip.frames
          ? { ...clip, frames: editableFrames(clip) }
          : clip,
      )
    : clips;
}
