import type { Project } from "./schemas/commands";
import { archivalSilence } from "./archival-silence";

export const recordingBreakFrames = 45;

export const finderLimits = {
  query: 140,
  projects: 48,
  clips: 4_000,
  results: 12,
};

export type FinderClue = {
  query: string;
  includeYearNotes: boolean;
  compareYears?: true;
  markedPhrases?: true;
};
export type FinderInput = FinderClue & { projectId?: string };
export type MemoryReason =
  | "transcript"
  | "ownerVoice"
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
// Some old catalogs use the original digest as the clip ID. Resolve a
// comparison's source number against the catalog already on the owner page.
export type YearPhraseMatch = Omit<MemoryMatch, "clipId"> & {
  clipId?: never;
  documentedYear: number;
  yearReview?: string;
  canJoinMovie?: true;
  markedWords?: string;
  unverifiedSource?: true;
  savedFilm?: { movieId: string; frame: number; review: string };
  outFrame: number;
};
export type FinderResult = {
  matches: (MemoryMatch | YearPhraseMatch)[];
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
    Object.keys(input).some(
      (key) =>
        ![
          "query",
          "includeYearNotes",
          "projectId",
          "compareYears",
          "markedPhrases",
        ].includes(key),
    ) ||
    typeof input.query !== "string" ||
    input.query.length > finderLimits.query ||
    typeof input.includeYearNotes !== "boolean" ||
    ("compareYears" in input &&
      (input.compareYears !== true || input.includeYearNotes)) ||
    ("markedPhrases" in input &&
      (input.markedPhrases !== true ||
        input.includeYearNotes ||
        "compareYears" in input))
  )
    return;
  const scope = "projectId" in input ? input.projectId : undefined;
  if (
    "projectId" in input &&
    (typeof scope !== "string" || !/^[a-z0-9_-]{1,128}$/i.test(scope))
  )
    return;
  const query = input.query.trim();
  if (/[\p{L}\p{N}]/u.test(query))
    return {
      query,
      includeYearNotes: input.includeYearNotes,
      ...("compareYears" in input && { compareYears: true as const }),
      ...("markedPhrases" in input && { markedPhrases: true as const }),
      ...(typeof scope === "string" && { projectId: scope }),
    };
}

export function hasFinderCatalog<
  P extends Pick<Project, "id" | "mode" | "catalog">,
>(project: P): project is P & { catalog: NonNullable<Project["catalog"]> } {
  return (
    project.mode !== "fixture" &&
    project.catalog?.projectId === project.id &&
    Array.isArray(project.catalog.clips) &&
    project.catalog.clips.length > 0
  );
}

export function canSuggestVoice(p: Project) {
  return (
    hasFinderCatalog(p) &&
    !!p.protectVoices &&
    !p.voiceNote &&
    p.musicId !== archivalSilence &&
    !p.proposal &&
    p.run.status === "succeeded" &&
    !!p.output?.receipt &&
    !!p.edl &&
    p.catalog.clips.some((c) => c.hasAudio && !c.photo && c.voice?.length)
  );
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
