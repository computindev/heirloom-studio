import { foldClipText, searchClips } from "../../clip-search";
import {
  finderInput,
  finderLimits,
  type FinderInput,
  type FinderResult,
  type MemoryMatch,
  type MemoryReason,
} from "../../library-finder-contract";
import type { Project } from "../../schemas/commands";
import type { Catalog } from "../../schemas/contracts";
import type { YearNote } from "./years";

type Clip = Catalog["clips"][number];
type SavedProject = Pick<
  Project,
  "id" | "name" | "mode" | "catalog" | "evidence" | "indexErrors"
>;
type Event = Extract<MemoryReason, "voice" | "laughter" | "sonrisa" | "abrazo">;

const filler = new Set(
  `a al alguna alguien algun busco busca buscar buscame clip clips completa con
  cuales cual cuando de del donde el ella ellos empezo empece en encontre encontrar
  ensename era estaban estaba ese esa es estan este estoy fue hay la las lo los
  me mi mis momento momentos muestrame o para por puso que quiero recuerdo recuerdos
  se si sin su sus te un una unas unos ve ver video videos y`.split(/\s+/),
);
const eventWords: Record<Event, readonly string[]> = {
  laughter: [
    "risa",
    "risas",
    "carcajada",
    "carcajadas",
    "reir",
    "riendo",
    "reia",
    "rieron",
  ],
  voice: ["voz", "voces"],
  sonrisa: ["sonrisa", "sonrisas", "sonriendo"],
  abrazo: ["abrazo", "abrazos", "abrazando"],
};
const eventNames = Object.keys(eventWords) as Event[];

function parse(query: string) {
  const text = foldClipText(query);
  if (/^\s*[«“"]/.test(query) && /[»”"]\s*$/.test(query))
    return { phrase: text, words: [] };
  const tokens = text.split(" ");
  const events = eventNames.filter((kind) =>
    eventWords[kind].some((word) => tokens.includes(word)),
  );
  const moment = events.length === 1 ? events[0] : undefined;
  const years = [
    ...new Set(tokens.filter((word) => /^[1-9]\d{3}$/.test(word))),
  ];
  const year = years.length === 1 ? Number(years[0]) : undefined;
  const words = [
    ...new Set(
      tokens.filter(
        (word) =>
          !filler.has(word) &&
          !(year && (word === "ano" || word === String(year))) &&
          !(moment && eventWords[moment].includes(word)),
      ),
    ),
  ];
  return { words, moment, year };
}

function textMatcher(words: readonly string[], phrase?: string) {
  return (candidate: string) => {
    const text = ` ${foldClipText(candidate)} `;
    if (phrase) return text.includes(` ${phrase} `);
    return words.every((word) => text.includes(` ${word} `));
  };
}

function searchable(clip: Clip): Clip {
  if (!clip.reservedVoice?.length) return clip;
  const visible = ({
    inFrame,
    outFrame,
  }: {
    inFrame: number;
    outFrame: number;
  }) =>
    !clip.reservedVoice!.some(
      (r) => r.inFrame < outFrame && r.outFrame > inFrame,
    );
  return {
    ...clip,
    transcript: clip.transcript?.filter(visible) ?? null,
    voice: clip.voice?.filter(visible) ?? null,
    laughter: clip.laughter?.filter(visible) ?? null,
    moments: clip.moments?.filter(visible),
  };
}

export function findMemories<A extends SavedProject>(
  projects: readonly A[],
  raw: FinderInput,
  loadNotes?: (projectId: string) => readonly YearNote[],
  canOpen?: (project: A, clip: Clip) => boolean,
): FinderResult {
  const response: FinderResult = {
    matches: [],
    scanLimit: projects.length > finderLimits.projects,
    resultLimit: false,
    suggestionsNeeded: false,
    notesUnavailable: false,
    mediaUnavailable: false,
  };
  const input = finderInput(raw);
  if (!input) return { ...response, suggestionsNeeded: true };
  const { words, phrase, year, moment } = parse(input.query);
  const hasTopic = !!(words.length || phrase);
  if (!hasTopic && !moment && !year)
    return { ...response, suggestionsNeeded: true };
  const topicMatches = textMatcher(words, phrase);
  const yearMatches = year
    ? textMatcher([...words, String(year)])
    : topicMatches;
  const ranked: [MemoryMatch[], MemoryMatch[], MemoryMatch[]] = [[], [], []];
  let scanned = 0;
  for (const project of projects.slice(0, finderLimits.projects)) {
    const { id, catalog } = project;
    if (!catalog || catalog.projectId !== id || project.mode === "fixture")
      continue;
    const remaining = finderLimits.clips - scanned;
    if (catalog.clips.length > remaining) response.scanLimit = true;
    if (!remaining) break;
    const notes = new Map<string, YearNote>();
    if (input.includeYearNotes && loadNotes) {
      try {
        for (const note of loadNotes(id))
          if (!note.exclude && !note.approximate)
            notes.set(note.sourceHash, note);
      } catch {
        response.notesUnavailable = true;
      }
    }
    for (const [index, saved] of catalog.clips.slice(0, remaining).entries()) {
      scanned++;
      if (
        Object.hasOwn(project.indexErrors ?? {}, saved.clipId) ||
        project.evidence?.[saved.clipId]?.provider === "fixture"
      )
        continue;
      const clip = searchable(saved);
      const source = {
        catalog: { ...catalog, clips: [clip] as const },
        evidence: project.evidence,
      };
      const cueHits = moment ? searchClips(source, { moment }).hits : [];
      if (moment && !cueHits.length) continue;
      const note = notes.get(clip.sourceHash);
      const byYear = !!(year && note?.year === year);
      const byNote = !!(
        note &&
        (!year || byYear) &&
        (hasTopic
          ? topicMatches(`${note.event ?? ""} ${note.subject ?? ""}`)
          : byYear)
      );
      const byText =
        hasTopic || (year && !byYear)
          ? searchClips(source, {}, byYear ? topicMatches : yearMatches).hits
          : [];
      const textHit = byText[0];
      if ((hasTopic || year) && !textHit && !byNote) continue;
      if (canOpen && !canOpen(project, clip)) {
        response.mediaUnavailable = true;
        continue;
      }
      const evidence: MemoryReason[] = [];
      if (textHit)
        evidence.push(
          textHit.kind === "transcript" ? "transcript" : "description",
        );
      if (byNote || byYear) evidence.push("note");
      const windows = moment
        ? cueHits
        : byText.length
          ? byText
          : [{ inFrame: 0, outFrame: undefined }];
      const rank =
        moment || evidence.includes("transcript")
          ? 0
          : evidence.includes("description")
            ? 1
            : 2;
      const group = ranked[rank];
      const seen = new Set<string>();
      for (const { inFrame, outFrame } of windows) {
        const key = `${inFrame}:${outFrame}`;
        if (seen.has(key)) continue;
        if (group.length >= finderLimits.results) {
          response.resultLimit = true;
          break;
        }
        seen.add(key);
        group.push({
          projectId: id,
          projectName: project.name,
          clipId: clip.clipId,
          clipNumber: index + 1,
          photo: !!clip.photo,
          hasAudio: clip.hasAudio,
          inFrame,
          ...(outFrame !== undefined && { outFrame }),
          reasons: moment ? [moment, ...evidence] : evidence,
        });
      }
    }
  }
  const matches = ranked.flat();
  response.resultLimit ||= matches.length > finderLimits.results;
  response.matches = matches.slice(0, finderLimits.results);
  return response;
}
