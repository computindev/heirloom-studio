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

export function localOtherCut(p: Project) {
  return (
    !!p.edl &&
    (p.mode !== "automatic" || !!p.edl.keptMoment || !!p.localAssembly)
  );
}

export const otherCutNotices = {
  continuous:
    "No encontré otro orden que mantenga las tomas y las grabaciones continuas. Puedes elegir otros fragmentos en Montaje.",
  exhausted:
    "Ya viste los otros órdenes que encontré para estas tomas. Puedes elegir otros fragmentos en Montaje.",
  repeated:
    "El Director devolvió un montaje que ya viste. Conservé tu versión guardada.",
};
