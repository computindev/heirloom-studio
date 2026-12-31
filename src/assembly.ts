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
