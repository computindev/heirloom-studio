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
