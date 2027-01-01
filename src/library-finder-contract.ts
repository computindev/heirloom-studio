import type { Project } from "./schemas/commands";

export const finderLimits = {
  query: 140,
  projects: 48,
  clips: 4_000,
  results: 12,
};

export type FinderInput = { query: string; includeYearNotes: boolean };
export type MemoryReason =
  | "transcript"
  | "description"
  | "voice"
  | "laughter"
  | "sonrisa"
  | "abrazo"
  | "note";

export type MemoryCue = {
  projectId: string;
  clipId: string;
  inFrame: number;
  outFrame?: number;
  reviewAudio?: true;
  clipSnapshot?: string;
};
export type MemoryMatch = MemoryCue & {
  projectName: string;
  clipNumber: number;
  hasAudio: boolean;
  photo: boolean;
  reasons: MemoryReason[];
};
export type FinderResult = {
  matches: MemoryMatch[];
  scanLimit: boolean;
  resultLimit: boolean;
  suggestionsNeeded: boolean;
  notesUnavailable: boolean;
  mediaUnavailable: boolean;
};

export function finderInput(input: unknown): FinderInput | undefined {
  if (
    !input ||
    typeof input !== "object" ||
    !("query" in input) ||
    !("includeYearNotes" in input)
  )
    return;
  if (
    Object.keys(input).length !== 2 ||
    typeof input.query !== "string" ||
    input.query.length > finderLimits.query ||
    typeof input.includeYearNotes !== "boolean"
  )
    return;
  const query = input.query.trim();
  if (/[\p{L}\p{N}]/u.test(query))
    return { query, includeYearNotes: input.includeYearNotes };
}

export function clipForCue(project: Project | undefined, cue: MemoryCue) {
  if (
    !project ||
    project.id !== cue.projectId ||
    project.catalog?.projectId !== cue.projectId ||
    project.mode === "fixture" ||
    project.evidence?.[cue.clipId]?.provider === "fixture" ||
    Object.hasOwn(project.indexErrors ?? {}, cue.clipId)
  )
    return;
  const clip = project.catalog?.clips.find((c) => c.clipId === cue.clipId);
  if (
    clip &&
    Number.isSafeInteger(cue.inFrame) &&
    cue.inFrame >= 0 &&
    cue.inFrame < clip.frames &&
    (cue.outFrame === undefined ||
      (Number.isSafeInteger(cue.outFrame) &&
        cue.outFrame > cue.inFrame &&
        cue.outFrame <= clip.frames))
  )
    return clip;
}
