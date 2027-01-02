import {
  foldClipText,
  previewNeedsReview,
  previewRange,
  searchClips,
} from "../../clip-search";
import {
  finderInput,
  finderLimits,
  hasFinderCatalog,
  type FinderClue,
  type FinderResult,
  type MemoryMatch,
  type MemoryReason,
  type YearPhraseMatch,
} from "../../library-finder-contract";
import type { Piece } from "../../arrange";
import { hash } from "./bounds";
import { exchangePauseFrames, exchanges, sensitiveAudio } from "../../dialogue";
import type { Project } from "../../schemas/commands";
import type { Catalog } from "../../schemas/contracts";
import { isConfirmedNote, type ConfirmedNote } from "../../year-date";
import type { YearNote, VoiceMark } from "./years";
import { canMarkRange, safeMarkWords } from "../../voice-mark";

type WithMark = { voiceMark?: VoiceMark };

type Clip = Catalog["clips"][number];
type SavedProject = Pick<
  Project,
  | "id"
  | "name"
  | "mode"
  | "catalog"
  | "evidence"
  | "indexErrors"
  | "editingDigests"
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

// A transcription boundary is often just a breath. Require the exact
// word sequence and return only the lines it actually touches.
function spokenPhrase(clip: Clip, phrase: string, spokenOnly = false) {
  const matches: { kind: "transcript"; inFrame: number; outFrame: number }[] =
    [];
  if (!clip.hasAudio || !clip.transcript?.length) return matches;
  const words = phrase.split(" ");
  const window: { word: string; inFrame: number; outFrame: number }[] = [];
  for (const line of [...clip.transcript].sort(
    (a, b) => a.inFrame - b.inFrame,
  )) {
    const { inFrame, outFrame } = line;
    const text = foldClipText(line.text);
    if (
      !text ||
      (spokenOnly && /[()[\]♪♫]/u.test(line.text)) ||
      !Number.isSafeInteger(inFrame) ||
      !Number.isSafeInteger(outFrame) ||
      inFrame < 0 ||
      inFrame >= outFrame ||
      outFrame > clip.frames
    ) {
      window.length = 0;
      continue;
    }
    const previous = window.at(-1);
    if (
      line.omissionBefore ||
      (previous && inFrame - previous.outFrame > exchangePauseFrames)
    )
      window.length = 0;
    for (const word of text.split(" ")) {
      if (window.length === words.length) window.shift();
      window.push({ word, inFrame, outFrame });
      if (
        word !== words.at(-1) ||
        window.length !== words.length ||
        !words.every((value, i) => value === window[i].word)
      )
        continue;
      const start = window[0].inFrame;
      const end = Math.max(...window.map((t) => t.outFrame));
      if (
        clip.reservedVoice?.some((r) => r.inFrame < end && start < r.outFrame)
      )
        continue;
      const last = matches.at(-1);
      if (last?.inFrame !== start || last.outFrame !== end)
        matches.push({ kind: "transcript", inFrame: start, outFrame: end });
    }
    if (line.omissionAfter) window.length = 0;
  }
  return matches;
}

function comparablePhrase(clip: Clip, phrase: string) {
  if (clip.photo || !clip.hasAudio || clip.reservedVoice?.length) return;
  const hits = spokenPhrase(clip, phrase, true);
  if (!hits.length) return;
  // Check the complete exchange, including a privacy request in a nearby
  // reply. Compare only the actual matching lines, without gesture padding.
  const privateExchanges = exchanges(clip).filter((e) =>
    sensitiveAudio(clip, e),
  );
  return hits.find(({ inFrame, outFrame }) => {
    const preview = previewRange(clip, inFrame, outFrame);
    return (
      preview.inFrame === inFrame &&
      preview.outFrame === outFrame &&
      outFrame - inFrame <= 18000 &&
      !privateExchanges.some(
        (e) => e.inFrame < outFrame && inFrame < e.outFrame,
      ) &&
      !previewNeedsReview(clip, inFrame, outFrame)
    );
  });
}

// Match a run of contiguous source frames on the soundtrack. A photo may
// replace the picture without interrupting that run.
export function markedMovieFrame(
  cuts: readonly Piece[],
  clipId: string,
  inFrame: number,
  outFrame: number,
) {
  let movie = 0;
  let run:
    { sourceStart: number; sourceEnd: number; movieStart: number } | undefined;
  let frame: number | undefined;
  for (const cut of cuts) {
    if (cut.clipId !== clipId || !cut.keepOriginalAudio) {
      run = undefined;
    } else {
      if (!run || run.sourceEnd !== cut.inFrame)
        run = {
          sourceStart: cut.inFrame,
          sourceEnd: cut.inFrame,
          movieStart: movie,
        };
      // Count a complete occurrence only at its exclusive end, even when a
      // later adjacent cut continues the same original.
      if (
        run.sourceStart <= inFrame &&
        cut.inFrame < outFrame &&
        cut.outFrame >= outFrame
      ) {
        if (frame !== undefined) return;
        frame = run.movieStart + inFrame - run.sourceStart;
      }
      run.sourceEnd = cut.outFrame;
    }
    movie += cut.outFrame - cut.inFrame;
  }
  return frame;
}

export function findMemories<A extends SavedProject>(
  projects: readonly A[],
  raw: FinderClue,
  loadNotes?: (projectId: string) => readonly (YearNote & WithMark)[],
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
  // “Te quiero” has no topic tokens. Search the actual words and only
  // suggest a different clue if there is no matching speech.
  const speechOnly = !hasTopic && !moment && !year;
  const topicMatches = textMatcher(words, phrase);
  const yearMatches = year
    ? textMatcher([...words, String(year)])
    : topicMatches;
  // Reserve space for distinct sources before repeats. Present the selected
  // page in evidence order, alternating projects within each tier.
  type Ranked = {
    match: MemoryMatch;
    clip: Clip;
    tier: number;
    occurrence: number;
    source: number;
  };
  const page: Ranked[] = [];
  const order = (a: Ranked, b: Ranked) =>
    a.tier - b.tier || a.occurrence - b.occurrence || a.source - b.source;
  const priority = (a: Ranked, b: Ranked) =>
    Number(a.occurrence > 0) - Number(b.occurrence > 0) || order(a, b);
  const folded = foldClipText(input.query);
  const exact =
    phrase ??
    (speechOnly || (folded.includes(" ") && (hasTopic || year))
      ? folded
      : undefined);
  const privateSpeech = input.compareYears || input.markedPhrases;
  const seenOriginals = new Set<string>();
  const dated = new Map<string, { match: YearPhraseMatch; clip: Clip }>();
  let scanned = 0;
  for (const project of projects.slice(0, finderLimits.projects)) {
    if (!hasFinderCatalog(project)) continue;
    const { id, catalog } = project;
    const remaining = finderLimits.clips - scanned;
    if (catalog.clips.length > remaining) response.scanLimit = true;
    if (!remaining) break;
    const notes = new Map<string, ConfirmedNote & WithMark>();
    if (
      (privateSpeech || (!speechOnly && input.includeYearNotes)) &&
      loadNotes
    ) {
      try {
        for (const note of loadNotes(id))
          if (isConfirmedNote(note)) notes.set(note.sourceHash, note);
      } catch {
        response.notesUnavailable = true;
      }
    }
    const sourcesPerTier = [0, 0, 0, 0];
    for (const [index, saved] of catalog.clips.slice(0, remaining).entries()) {
      scanned++;
      if (privateSpeech) {
        // Copies can carry different dates or privacy decisions. A repeat
        // disqualifies even an earlier candidate from this bounded search.
        if (seenOriginals.has(saved.sourceHash)) {
          dated.delete(saved.sourceHash);
          continue;
        }
        seenOriginals.add(saved.sourceHash);
      }
      if (
        Object.hasOwn(project.indexErrors ?? {}, saved.clipId) ||
        project.evidence?.[saved.clipId]?.provider === "fixture"
      )
        continue;
      if (privateSpeech) {
        const note = notes.get(saved.sourceHash);
        if (!note) continue;
        const mark = note.voiceMark;
        const marked =
          mark &&
          mark.sourceHash === saved.sourceHash &&
          safeMarkWords(mark.words) &&
          folded &&
          (" " + foldClipText(mark.words) + " ").includes(" " + folded + " ") &&
          canMarkRange(saved, mark.inFrame, mark.outFrame)
            ? mark
            : undefined;
        const hit =
          marked ??
          (input.compareYears ? comparablePhrase(saved, folded) : undefined);
        if (!hit) continue;
        if (canOpen && !canOpen(project, saved)) {
          response.mediaUnavailable = true;
          continue;
        }
        dated.set(saved.sourceHash, {
          clip: saved,
          match: {
            documentedYear: note.year,
            projectId: id,
            projectName: project.name,
            clipNumber: index + 1,
            photo: false,
            hasAudio: true,
            inFrame: hit.inFrame,
            outFrame: hit.outFrame,
            reasons: [marked ? "ownerVoice" : "transcript"],
            ...(input.markedPhrases && marked && { markedWords: marked.words }),
            ...(input.compareYears &&
            marked &&
            project.editingDigests?.[saved.clipId]
              ? { canJoinMovie: true as const }
              : {}),
          },
        });
        continue;
      }
      const clip = searchable(saved);
      const source = {
        catalog: { ...catalog, clips: [clip] as const },
        evidence: project.evidence,
      };
      const literal = exact ? spokenPhrase(clip, exact) : [];
      if (speechOnly && !literal.length) continue;
      // Preserve the full exchange when evaluating sensitive laughter evidence.
      const eventSource =
        moment === "laughter" && clip !== saved
          ? { ...source, catalog: { ...catalog, clips: [saved] as const } }
          : source;
      const cueHits =
        moment && !literal.length
          ? searchClips(eventSource, { moment }).hits
          : [];
      if (moment && !cueHits.length && !literal.length) continue;
      const note = notes.get(clip.sourceHash);
      const byYear = !!(year && note?.year === year);
      const byNote = !!(
        note &&
        (!year || byYear) &&
        (hasTopic
          ? topicMatches(
              `${note.event ?? ""} ${note.subject ?? ""} ${note.place ?? ""}`,
            )
          : byYear)
      );
      const byText = literal.length
        ? literal
        : hasTopic || (year && !byYear)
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
      if (!literal.length && (byNote || byYear)) evidence.push("note");
      const windows = cueHits.length
        ? cueHits
        : byText.length
          ? byText
          : [{ inFrame: 0, outFrame: undefined }];
      const tier = literal.length
        ? 0
        : cueHits.length || evidence.includes("transcript")
          ? 1
          : evidence.includes("description")
            ? 2
            : 3;
      const sourceOrder = sourcesPerTier[tier]++;
      const seen = new Set<string>();
      for (const { inFrame, outFrame } of windows) {
        const key = `${inFrame}:${outFrame}`;
        if (seen.has(key)) continue;
        const entry: Ranked = {
          clip: saved,
          tier,
          source: sourceOrder,
          occurrence: seen.size,
          match: {
            projectId: id,
            projectName: project.name,
            clipId: clip.clipId,
            clipNumber: index + 1,
            photo: !!clip.photo,
            hasAudio: clip.hasAudio,
            inFrame,
            ...(outFrame !== undefined && { outFrame }),
            reasons:
              cueHits.length && moment ? [moment, ...evidence] : evidence,
          },
        };
        if (page.length === finderLimits.results) {
          response.resultLimit = true;
          if (priority(entry, page[page.length - 1]) >= 0) break;
          page.pop();
        }
        if (previewNeedsReview(saved, inFrame, outFrame))
          entry.match.reviewAudio = true;
        seen.add(key);
        page.push(entry);
        page.sort(priority);
      }
    }
  }
  if (input.markedPhrases) {
    response.matches = [...dated.values()]
      .slice(0, finderLimits.results)
      .map(({ match, clip }) => ({ ...match, clipSnapshot: hash(clip) }));
    response.resultLimit = dated.size > finderLimits.results;
    return response;
  }
  if (input.compareYears) {
    const byYear = new Map<number, { match: YearPhraseMatch; clip: Clip }>();
    // A single visible result per year. Prefer an owner's marked selection
    // to an automatic match, and verified editing media for the shared film.
    const rank = (hit: YearPhraseMatch) =>
      hit.canJoinMovie ? 2 : hit.reasons.includes("ownerVoice") ? 1 : 0;
    for (const entry of dated.values()) {
      const previous = byYear.get(entry.match.documentedYear);
      if (!previous || rank(previous.match) < rank(entry.match))
        byYear.set(entry.match.documentedYear, entry);
    }
    if (byYear.size >= 2)
      response.matches = [...byYear.values()]
        .sort((a, b) => a.match.documentedYear - b.match.documentedYear)
        .slice(0, finderLimits.results)
        .map(({ match, clip }) => ({ ...match, clipSnapshot: hash(clip) }));
    response.resultLimit = byYear.size > finderLimits.results;
    return response;
  }
  response.matches = page
    .sort(order)
    .map(({ match, clip }) => ({ ...match, clipSnapshot: hash(clip) }));
  response.suggestionsNeeded =
    speechOnly && !page.length && !response.mediaUnavailable;
  return response;
}
