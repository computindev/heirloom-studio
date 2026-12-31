import type { MemoryCue } from "./library-finder-contract";

// One navigation in this tab. Router state is persisted in browser history.
let nextCue: MemoryCue | undefined;

export function sendMemoryCue(cue: MemoryCue) {
  nextCue = cue;
}

export function takeMemoryCue(projectId: string) {
  if (nextCue?.projectId !== projectId) return;
  const cue = nextCue;
  nextCue = undefined;
  return cue;
}
