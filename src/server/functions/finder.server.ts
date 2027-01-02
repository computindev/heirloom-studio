import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import {
  finderInput,
  finderLimits,
  hasFinderCatalog,
} from "../../library-finder-contract";
import { findMemories, markedMovieFrame } from "../editorial/finder";
import { readRow, readStore } from "../editorial/year-store";
import type { YearNote } from "../editorial/years";
import { hash } from "../editorial/bounds";
import type { Project } from "../../schemas/commands";
import type { DatabaseSync } from "node:sqlite";
import {
  cataloguedProjects,
  findProject,
  matchesCurrentPublishedEdit,
  mediaFile,
  root,
} from "../jobs/db";
import { published } from "../chapters/films";
import { library } from "../chapters/store";
import { archivalSilence } from "../../archival-silence";
import { local } from "./local.server";

// A second local browser can miss the notebook broadcast. Bind each
// listening request to the same bounded library and notebook snapshot.
// No search phrase, source text or browsing history is kept.
function comparisonState(db: DatabaseSync, projects: readonly Project[]) {
  const lookup = db.prepare(
    "SELECT revision,data FROM memories WHERE project=?",
  );
  let remaining = finderLimits.clips;
  const checked: string[] = [];
  const counts = new Map<string, number>();
  const noted = new Set<string>();
  // Never concatenate an entire library into one string. Include notebook
  // contents in case a restored library starts again at the same revision.
  for (const p of projects.slice(0, finderLimits.projects)) {
    if (!hasFinderCatalog(p)) continue;
    if (!remaining) break;
    const clips = p.catalog.clips.slice(0, remaining);
    remaining -= clips.length;
    // Like findMemories, count originals before any eligibility checks.
    // A copy without a notebook can still disqualify the other recording.
    const notebook = lookup.get(p.id);
    for (const { sourceHash } of clips) {
      counts.set(sourceHash, (counts.get(sourceHash) ?? 0) + 1);
      if (notebook) noted.add(sourceHash);
    }
    if (!notebook) continue;
    checked.push(
      hash([
        p.id,
        p.mode,
        p.catalog.fps,
        clips.map((c) => [
          c,
          p.indexErrors?.[c.clipId],
          p.evidence?.[c.clipId]?.provider,
          p.editingDigests?.[c.clipId],
        ]),
        notebook,
      ]),
    );
  }
  // Export activity can reorder projects or finish an unrelated import.
  // Only canonicalize after applying the same scan budget as the search.
  const duplicates = [...noted].filter((source) => counts.get(source)! > 1);
  return hash([checked.sort(), duplicates.sort()]);
}

function reviewId(
  scoped: boolean,
  state: string,
  projectId: string,
  clipId: string,
  start: number,
  end: number,
) {
  return (scoped ? "s" : "l") + hash([state, projectId, clipId, start, end]);
}

function checkReview(
  review: string,
  projectId: string,
  check: (scoped: boolean, state: string, db: DatabaseSync) => boolean,
) {
  if (!/^[ls][a-f0-9]{64}$/.test(review)) return false;
  const scoped = review.startsWith("s");
  const projects = scoped
    ? [findProject(projectId)].filter((p): p is Project => !!p)
    : cataloguedProjects(finderLimits.projects);
  return readStore(root, (db) => {
    if (!db) return false;
    db.exec("BEGIN");
    return check(scoped, comparisonState(db, projects), db);
  });
}

export function currentYearPassage(
  review: string,
  projectId: string,
  clipId: string,
  from: number,
  to: number,
) {
  return checkReview(
    review,
    projectId,
    (scoped, state) =>
      reviewId(scoped, state, projectId, clipId, from, to) === review,
  );
}

function markedFilm(
  p: Project,
  clipId: string,
  from: number,
  to: number,
  passage: string,
) {
  const { edl, output } = p;
  if (
    !edl ||
    !output?.receipt ||
    p.musicId === archivalSilence ||
    p.run.status !== "succeeded" ||
    p.proposal ||
    p.proposalId ||
    p.stories?.length ||
    edl.catalogHash !== hash(p.catalog)
  )
    return;
  const frame = markedMovieFrame(edl.acts.flat(), clipId, from, to);
  if (frame === undefined || !matchesCurrentPublishedEdit(p)) return;
  const edition = {
    projectId: p.id,
    movieId: output.id,
    revision: p.revision,
    sha256: output.receipt.final.sha256,
  };
  try {
    library(root, false, (db) => published(db, edition));
  } catch {
    // A damaged publication cannot suppress a still-playable original.
    return;
  }
  return {
    movieId: output.id,
    frame,
    review: passage[0] + hash(["marked-film", passage, edition, frame, edl]),
  };
}

// The player can make later range requests from a different browser session.
// Reconstruct its selection from the notebook. No search words travel in the URL.
export function currentMarkedFilm(
  p: Project,
  movieId: string,
  clipNumber: number,
  review: string,
) {
  const clip = p.catalog?.clips[clipNumber - 1];
  if (!clip || p.output?.id !== movieId || !mediaFile(p, clip.proxyId))
    return false;
  return checkReview(review, p.id, (scoped, state, db) => {
    const mark = readRow(p.id, db).state.voiceMarks?.find(
      (m) => m.sourceHash === clip.sourceHash,
    );
    if (!mark) return false;
    const passage = reviewId(
      scoped,
      state,
      p.id,
      clip.clipId,
      mark.inFrame,
      mark.outFrame,
    );
    return (
      markedFilm(p, clip.clipId, mark.inFrame, mark.outFrame, passage)
        ?.review === review
    );
  });
}

export function searchOwnerLibrary(raw: unknown) {
  local(getRequest());
  setResponseHeader("Cache-Control", "private, no-store");
  return lookupLibrary(raw);
}

export function lookupLibrary(raw: unknown) {
  const input = finderInput(raw);
  if (!input) return null;
  const { projectId, ...clue } = input;
  const scoped = projectId ? findProject(projectId) : undefined;
  if (
    projectId &&
    (!scoped || scoped.id !== projectId || !hasFinderCatalog(scoped))
  )
    return { scopeUnavailable: true } as const;
  const projects = scoped
    ? [scoped]
    : cataloguedProjects(finderLimits.projects + 1);
  const search = (notes?: (projectId: string) => readonly YearNote[]) =>
    findMemories(projects, clue, notes, (project, clip) => {
      try {
        return !!mediaFile(project, clip.proxyId);
      } catch {
        return false;
      }
    });
  const privateSpeech = input.compareYears || input.markedPhrases;
  if (!input.includeYearNotes && !privateSpeech) return search();
  try {
    return readStore(root, (db) => {
      if (db) db.exec("BEGIN");
      const result = search((id) => {
        const { entries, voiceMarks } = readRow(id, db).state;
        if (!privateSpeech || !voiceMarks?.length) return entries;
        const bySource = new Map(voiceMarks.map((m) => [m.sourceHash, m]));
        return entries.map((note) => {
          const voiceMark = bySource.get(note.sourceHash);
          return voiceMark ? { ...note, voiceMark } : note;
        });
      });
      if (privateSpeech && db && result.matches.length) {
        const state = comparisonState(db, projects);
        for (const hit of result.matches) {
          if (!("documentedYear" in hit)) continue;
          const project = projects.find((p) => p.id === hit.projectId);
          const clip = project?.catalog?.clips[hit.clipNumber - 1];
          if (!project || !clip) throw Error();
          hit.yearReview = reviewId(
            !!scoped,
            state,
            hit.projectId,
            clip.clipId,
            hit.inFrame,
            hit.outFrame,
          );
          if (input.markedPhrases) {
            const film = markedFilm(
              project,
              clip.clipId,
              hit.inFrame,
              hit.outFrame,
              hit.yearReview,
            );
            if (film) hit.savedFilm = film;
          }
        }
      }
      return result;
    });
  } catch {
    return { ...search(), notesUnavailable: true };
  }
}
