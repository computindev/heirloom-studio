import type { DatabaseSync } from "node:sqlite";
import { Schema as S } from "effect";
import type { ChapterFilm, ProposeChapter } from "../../chapters";
import { choosingFirstFilm, photoFilm } from "../../year-film";
import { ChapterError, proposeChapter } from "../chapters";
import { published, previewId } from "../chapters/films";
import { library, read } from "../chapters/store";
import { hash } from "../editorial/bounds";
import {
  initialized,
  readRow,
  readStore,
  writeStore,
} from "../editorial/year-store";
import { FollowupDecision, FollowupKey, NoteError } from "../editorial/years";
import { matchesCurrentPublishedEdit, root } from "../jobs/db";
import {
  albumEventId,
  disputedSources,
  participatingAlbum,
  type Album,
} from "./album-traditions.server";

function currentFilm(album: Album): ChapterFilm | undefined {
  const p = album.project;
  const output = p.output;
  if (
    !output?.receipt ||
    p.proposal ||
    p.run.status !== "succeeded" ||
    !matchesCurrentPublishedEdit(p)
  )
    return;
  const film = {
    projectId: p.id,
    revision: p.revision,
    movieId: output.id,
    sha256: output.receipt.final.sha256,
  };
  // A damaged publication ledger must not be bypassed with a live receipt.
  library(root, false, (db) => published(db, film));
  return film;
}

function openingOf(album: Album) {
  const film = currentFilm(album);
  if (!film) return;
  const { story, last } = library(root, false, (db) => read(db, album.id));
  if (story.proposal) return;
  const first = story.chapters[0];
  if (
    first &&
    (first.movieId !== film.movieId ||
      first.revision !== film.revision ||
      first.sha256 !== film.sha256)
  )
    return;
  const clipIds = new Set(
    album.project.edl!.acts.flat().flatMap((c) => [c.clipId, c.cutawayPhotoId]),
  );
  const originals = new Set(
    album.project
      .catalog!.clips.filter((c) => clipIds.has(c.clipId))
      .map((c) => c.sourceHash),
  );
  return { album, film, story, originals, last };
}

function suggestion(
  opening: NonNullable<ReturnType<typeof openingOf>>,
  next: Album,
  wantedId?: string,
) {
  const { album, film, story, originals } = opening;
  if (
    !album.home ||
    !next.home ||
    album.id === next.id ||
    story.chapters.some((c) => c.projectId === next.id)
  )
    return;
  const p = next.project;
  const unmade = choosingFirstFilm(p);
  if (!unmade && !p.output) return;
  const disputed = disputedSources(album, next);
  for (const old of album.notes) {
    const older = old.source;
    if (!originals.has(older.sourceHash) || disputed.has(older.sourceHash))
      continue;
    const comparison = albumEventId(album.id, next.id, old.event);
    if (
      album.dismissed.includes(comparison) ||
      next.dismissed.includes(comparison)
    )
      continue;
    const byYear = new Map<number, (typeof older)[]>();
    for (const { event, source } of next.notes) {
      const clip = p.catalog!.clips[source.clipNumber - 1];
      if (
        event !== old.event ||
        source.year <= older.year ||
        originals.has(source.sourceHash) ||
        disputed.has(source.sourceHash) ||
        !clip.photo ||
        clip.hasAudio
      )
        continue;
      const group = byYear.get(source.year) ?? [];
      group.push(source);
      byYear.set(source.year, group);
    }
    for (const [newerYear, photos] of byYear) {
      if (photos.length < 2) continue;
      const id = hash([
        "notebook-followup",
        album.id,
        next.id,
        old.event,
        older.year,
        newerYear,
      ]);
      if ((wantedId && id !== wantedId) || next.dismissed.includes(id))
        continue;
      photos.sort(
        (a, b) =>
          (a.month ?? 0) - (b.month ?? 0) ||
          (a.day ?? 0) - (b.day ?? 0) ||
          a.clipNumber - b.clipNumber,
      );
      const sources = photos.map((s) => s.sourceHash);
      const plan = photoFilm(p, sources);
      if (!plan.acts) continue;
      let proposal: ProposeChapter | undefined;
      if (!unmade) {
        if (!plan.same && !photoFilm(p, sources, true).same) continue;
        const nextFilm = currentFilm(next);
        if (!nextFilm) continue;
        proposal = {
          projectId: album.id,
          expectedVersion: story.version,
          ...(!story.chapters.length && {
            first: { ...film, title: album.project.name.slice(0, 120) },
          }),
          next: { ...nextFilm, title: next.project.name.slice(0, 120) },
        };
        const last = opening.last;
        if (last?.decision === "dismiss") {
          const films = [
            ...(proposal.first ? [proposal.first] : story.chapters),
            proposal.next,
          ];
          if (
            library(root, false, (db) =>
              previewId(db, last.expectedVersion, films),
            ) === last.proposalId
          )
            continue;
        }
      }
      const review = hash([
        id,
        album.revision,
        next.revision,
        film,
        proposal,
        p.run.id,
        p.revision,
        story.version,
        older,
        photos,
      ]);
      return {
        openingId: album.id,
        projectId: next.id,
        id,
        review,
        openingFilm: film,
        proposal,
        label: old.label,
        older,
        photos,
        notesRevision: next.revision,
      };
    }
  }
}

export function featuredFollowup() {
  return readStore(root, (db) => {
    if (!db || !initialized(db)) return null;
    db.exec("BEGIN");
    const albums: Album[] = [];
    for (const row of db
      .prepare(
        `SELECT project FROM memories WHERE CASE WHEN json_valid(data) THEN
      json_extract(data,'$.home')=1 AND json_array_length(data,'$.albumEvents')>0 END ORDER BY project`,
      )
      .iterate()) {
      try {
        const album = participatingAlbum(String(row.project), db);
        if (album?.home && album.notes.length) albums.push(album);
      } catch {
        /* Unreadable notebooks cannot supply evidence. */
      }
    }
    for (const album of albums) {
      let opening;
      try {
        opening = openingOf(album);
      } catch {
        continue;
      }
      if (!opening) continue;
      for (const next of albums) {
        try {
          const idea = suggestion(opening, next);
          if (!idea) continue;
          const { openingId, projectId, id, review, older, photos } = idea;
          // The event label and date citations stay inside Clips.
          return {
            openingId,
            projectId,
            id,
            review,
            openingName: older.album,
            albumName: photos[0].album,
            olderYear: older.year,
            newerYear: photos[0].year,
            olderThumbnail: older.thumbnail,
            newerThumbnail: photos[0].thumbnail,
            count: photos.length,
          };
        } catch {
          /* Skip a damaged publication and try the next album. */
        }
      }
    }
    return null;
  });
}

function resolve(db: DatabaseSync, key: FollowupKey) {
  const album = participatingAlbum(key.openingId, db);
  const next = participatingAlbum(key.projectId, db);
  if (!album?.home || !next?.home) return;
  const opening = openingOf(album);
  return opening && suggestion(opening, next, key.id);
}

export function reviewFollowup(input: unknown) {
  const key = S.decodeUnknownSync(FollowupKey)(input);
  return readStore(root, (db) => {
    if (!db || !initialized(db)) return null;
    db.exec("BEGIN");
    return resolve(db, key) ?? null;
  });
}

export function checkFollowup(db: DatabaseSync, key: FollowupDecision) {
  const idea = resolve(db, key);
  if (!idea || idea.review !== key.review)
    throw new NoteError(
      "La selección o los permisos cambiaron. Vuelve a revisar las fotos y la película.",
    );
  return idea;
}

export function dismissFollowup(input: unknown) {
  const key = S.decodeUnknownSync(FollowupDecision)(input);
  return writeStore(root, (db) => {
    checkFollowup(db, key);
    const { state, revision } = readRow(key.projectId, db);
    db.prepare("UPDATE memories SET revision=?,data=? WHERE project=?").run(
      revision + 1,
      JSON.stringify({ ...state, dismissed: [...state.dismissed, key.id] }),
      key.projectId,
    );
  });
}

export async function previewFollowup(input: unknown) {
  const key = S.decodeUnknownSync(FollowupDecision)(input);
  const load = () => {
    const idea = reviewFollowup(key);
    if (!idea?.proposal || idea.review !== key.review)
      throw new NoteError(
        "La continuación cambió. Revisa las películas antes de continuar.",
      );
    return idea.proposal;
  };
  // The chapter service verifies both movies and consults the selection once
  // more under its write lock. The story stores ordinary titles and editions.
  try {
    const story = await proposeChapter(root, load(), load);
    return story.projectId;
  } catch (error) {
    if (error instanceof ChapterError) throw new NoteError(error.message);
    throw error;
  }
}
