import type { Project } from "./schemas/commands";

// Also works for projects saved by versions that only reported a generic
// Gemini error. The catalog, not the text of the error, is authoritative.
function prepared(p: Project) {
  return (
    p.mode === "automatic" &&
    !p.localOnly &&
    !p.edl &&
    !!p.catalog &&
    p.catalog.clips.reduce((n, clip) => n + clip.frames, 0) >= p.targetFrames &&
    (p.musicFrames ?? p.targetFrames) >= p.targetFrames
  );
}

export function readyForAssembly(p: Project) {
  return prepared(p) && !Object.keys(p.indexErrors ?? {}).length;
}

export function canFinishHere(p: Project) {
  return (
    p.run.status === "failed" &&
    p.run.operation !== "localAssembly" &&
    !p.proposal &&
    !p.output &&
    !p.history?.length &&
    !p.stories?.length &&
    !p.archive &&
    !p.familyLocal &&
    p.catalog?.projectId === p.id &&
    p.catalog.targetFrames === p.targetFrames &&
    !!p.grid &&
    prepared(p)
  );
}

export function canReopenStories(p: Project) {
  return (
    (p.run.status === "cancelled" || p.run.status === "failed") &&
    p.run.operation === "chooseStory" &&
    p.firstStoryExport?.runId === p.run.id &&
    p.firstStoryExport.options.length > 1 &&
    p.mode === "manual" &&
    !!p.discover &&
    !!p.chosenStory &&
    p.edl?.revision === p.revision &&
    p.edl.durationFrames === p.targetFrames &&
    !p.edl.keptMoment &&
    p.catalog?.projectId === p.id &&
    p.catalog.targetFrames === p.targetFrames &&
    !!p.grid &&
    !p.stories &&
    !p.proposal &&
    !p.output &&
    !p.history?.length &&
    !p.archive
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

export function localOtherCut(p: Project) {
  return (
    !!p.edl &&
    (p.mode !== "automatic" ||
      !!p.localOnly ||
      !!p.edl.keptMoment ||
      !!p.localAssembly)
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
