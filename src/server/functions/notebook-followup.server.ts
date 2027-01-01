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

function openingOf(album: Album, surface: "home" | "clips") {
  const film = currentFilm(album);
  if (!film) return;
  const { story, last, expiredNotebookDismissal } = library(root, false, (db) =>
    read(db, album.id),
  );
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
  // Clearing an expired preview allows an explicit new review. Home still
  // retires this pair, and a valid rejection suppresses it on both surfaces.
  const dismissed =
    last?.decision === "dismiss" &&
    (surface === "home" || !expiredNotebookDismissal)
      ? last
      : undefined;
  return { album, film, story, originals, dismissed };
}

function* suggestions(
  opening: NonNullable<ReturnType<typeof openingOf>>,
  next: Album,
  wantedId?: string,
) {
  const { album, film, story, originals, dismissed } = opening;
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
        if (dismissed) {
          const films = [
            ...(proposal.first ? [proposal.first] : story.chapters),
            proposal.next,
          ];
          if (
            library(root, false, (db) =>
              previewId(db, dismissed.expectedVersion, films),
            ) === dismissed.proposalId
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
      yield {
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

function eligibleAlbums(db: DatabaseSync) {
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
  return albums;
}

function* availableFollowups(db: DatabaseSync, target?: Album) {
  const albums = eligibleAlbums(db);
  for (const album of albums) {
    if (target?.id === album.id) continue;
    let opening;
    try {
      opening = openingOf(album, target ? "clips" : "home");
    } catch {
      continue;
    }
    if (!opening) continue;
    for (const next of target ? [target] : albums) {
      try {
        for (const idea of suggestions(opening, next)) {
          if (target || !next.openedFollowups?.includes(idea.id)) yield idea;
        }
      } catch {
        /* Skip a damaged publication and try the next album. */
      }
    }
  }
}

export function featuredFollowup() {
  return readStore(root, (db) => {
    if (!db || !initialized(db)) return null;
    db.exec("BEGIN");
    const idea = availableFollowups(db).next().value;
    if (!idea) return null;
    const { openingId, projectId, id, review, older, photos } = idea;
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
  });
}

function resolve(db: DatabaseSync, key: FollowupKey) {
  const album = participatingAlbum(key.openingId, db);
  const next = participatingAlbum(key.projectId, db);
  if (!album?.home || !next?.home) return;
  const opening = openingOf(album, "clips");
  return opening && suggestions(opening, next, key.id).next().value;
}

// The ordinary Clips entry recomputes current choices, including opened or
// restored ideas. Multiple older supporting photos need only one review link.
export function clipFollowups(db: DatabaseSync, projectId: string) {
  const next = participatingAlbum(projectId, db);
  if (!next?.home || next.notes.length < 2) return [];
  const seen = new Set<string>();
  const items = [];
  for (const idea of availableFollowups(db, next)) {
    if (seen.has(idea.id)) continue;
    seen.add(idea.id);
    items.push({
      openingId: idea.openingId,
      id: idea.id,
      openingName: idea.older.album,
      olderYear: idea.older.year,
      newerYear: idea.photos[0].year,
    });
  }
  return items;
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

function recordFollowup(input: unknown, open: boolean) {
  const key = S.decodeUnknownSync(FollowupDecision)(input);
  return writeStore(root, (db) => {
    checkFollowup(db, key);
    const { state, revision } = readRow(key.projectId, db);
    const opened = state.openedFollowups ?? [];
    if (open && opened.includes(key.id)) return;
    const next = open
      ? {
          ...state,
          openedFollowups: [...opened, key.id],
        }
      : { ...state, dismissed: [...state.dismissed, key.id] };
    db.prepare("UPDATE memories SET revision=?,data=? WHERE project=?").run(
      revision + 1,
      JSON.stringify(next),
      key.projectId,
    );
  });
}

export const openFollowup = (input: unknown) => recordFollowup(input, true);
export const dismissFollowup = (input: unknown) => recordFollowup(input, false);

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
