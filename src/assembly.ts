import type { Project } from "./schemas/commands";

// Also works for projects saved by versions that only reported a generic
// Gemini error. The catalog, not the text of the error, is authoritative.
export function readyForAssembly(p: Project) {
  return (
    p.mode === "automatic" &&
    !p.edl &&
    !!p.catalog &&
    !Object.keys(p.indexErrors ?? {}).length &&
    p.catalog.clips.reduce((n, clip) => n + clip.frames, 0) >= p.targetFrames &&
    (p.musicFrames ?? p.targetFrames) >= p.targetFrames
  );
}

// Offer the same recoverable target in Studio, project summaries and wait
// responses. Duplicate media can make the first edit impossible even before
// automatic indexing has a catalog to show.
export function shorterTarget(p: Project) {
  if (
    p.run.status !== "failed" ||
    p.edl ||
    Object.keys(p.indexErrors ?? {}).length
  )
    return;
  const frames = Math.min(
    p.musicFrames ?? p.targetFrames,
    p.run.availableFrames ??
      p.catalog?.clips.reduce((n, clip) => n + clip.frames, 0) ??
      p.targetFrames,
  );
  return Number.isSafeInteger(frames) && frames >= 45 && frames < p.targetFrames
    ? frames
    : undefined;
}
