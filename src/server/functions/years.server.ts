import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import type { DatabaseSync } from "node:sqlite";
import { Effect, Schema as S } from "effect";
import {
  applyYearChange,
  FilmApproval,
  edition,
  matchingIdeas,
  NoteError,
  ProjectId,
  readUpdate,
} from "../editorial/years";
import {
  initialized,
  readRow,
  readStore,
  writeStore,
  setFolderCredit,
  currentFolderCredits,
  clearVoiceSuggestion,
} from "../editorial/year-store";
import { hash } from "../editorial/bounds";
import { choosingFirstFilm, photoFilm } from "../../year-film";
import {
  get,
  acceptedFamilyFolder,
  familyPreview,
  checkSubmittedCredit,
  mediaFile,
  root,
  sourceDirectory,
  saveReviewedEdit,
} from "../jobs/db";
import { photoInput } from "../media/photo";
import { verifiedFile } from "../media/verified";
import { isConfirmedNote } from "../../year-date";
import { cameraDays, fitsNote } from "../../one-day";
import {
  DateReviewChanged,
  reviewJpegDates,
  verifyDayPhotos,
} from "./year-capture.server";
import { local } from "./local.server";

import {
  checkFollowup,
  reviewFollowup,
  clipFollowups,
} from "./notebook-followup.server";
import { checkAlbumDismissal } from "./album-traditions.server";
export {
  anotherAlbumYear,
  firstAlbumTradition,
} from "./album-traditions.server";

function currentCatalog(id: string) {
  const catalog = get(id).catalog;
  if (!catalog || catalog.projectId !== id)
    throw new NoteError("El catálogo no está disponible.");
  return catalog;
}

export function familyPlayback(input: {
  folderId: string;
  sourceHash: string;
}) {
  local(getRequest());
  const headers = new Headers({
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'",
    "Cross-Origin-Resource-Policy": "same-origin",
  });
  try {
    const { bytes, type } = familyPreview(input.folderId, input.sourceHash);
    headers.set("Content-Type", type);
    return new Response(new Uint8Array(bytes), { headers });
  } catch {
    return new Response(null, { status: 404, headers });
  }
}
function readNotebook(input: unknown, withFollowups: boolean) {
  const id = S.decodeUnknownSync(ProjectId)(input);
  const project = get(id);
  const catalog = project.catalog;
  if (
    project.id !== id ||
    (catalog && catalog.projectId !== id) ||
    (!catalog && !project.familyLocal)
  )
    throw new NoteError("El catálogo no está disponible.");
  const clips = catalog?.clips ?? [];
  const { revision, state, folderCredits, followups } = readStore(
    root,
    (db) => {
      if (withFollowups && db) db.exec("BEGIN");
      const row = readRow(id, db);
      const folder = row.state.contributions?.length
        ? acceptedFamilyFolder(project)
        : undefined;
      const selected =
        row.state.contributions?.filter((entry) =>
          clips.some((c) => c.sourceHash === entry.sourceHash),
        ) ?? [];
      return {
        ...row,
        followups:
          withFollowups && db && row.state.home && row.state.albumEvents?.length
            ? clipFollowups(db, id)
            : [],
        folderCredits: folder
          ? currentFolderCredits(db, folder.id, selected)
          : ({} as Record<string, string>),
      };
    },
  );
  const marks = new Map(state.voiceMarks?.map((m) => [m.sourceHash, m]));
  return {
    revision,
    followups,
    canReuseCredit: Object.keys(folderCredits).length > 0,
    folderCredits,
    entries: state.entries,
    voiceMarks: state.voiceMarks ?? [],
    // A change to the selected note resets its editor, even across a
    // same-revision restore. Keep private words out of React's element keys.
    voiceKeys: Object.fromEntries(
      state.entries.map((entry) => [
        entry.sourceHash,
        hash([entry, marks.get(entry.sourceHash)]),
      ]),
    ),
    contributions:
      state.contributions?.filter((entry) =>
        clips.some((clip) => clip.sourceHash === entry.sourceHash),
      ) ?? [],
    photoAccounts: project.familyLocal ? (state.photoAccounts ?? []) : [],
    home: state.home,
    albumEvents: state.albumEvents ?? [],
    discarded: state.dismissed.length,
    ideas: catalog
      ? matchingIdeas(state.entries, catalog).filter(
          (i) => !state.dismissed.includes(i.id),
        )
      : [],
  };
}

export function getYearNotes(input: unknown, withFollowups = false) {
  const { photoAccounts: _privateAccounts, ...notes } = readNotebook(
    input,
    withFollowups,
  );
  return notes;
}

export function getFamilyNotes(input: unknown) {
  const {
    revision,
    contributions,
    canReuseCredit,
    folderCredits,
    photoAccounts,
  } = readNotebook(input, false);
  return {
    revision,
    contributions,
    canReuseCredit,
    folderCredits,
    photoAccounts,
  };
}

export function editYears(input: unknown) {
  const { projectId, expectedRevision, action } = readUpdate(input);
  return writeStore(root, (db) => {
    const { revision, state } = readRow(projectId, db);
    if (expectedRevision !== revision)
      throw new NoteError(
        "Las notas cambiaron en otra pestaña. Revisa la versión guardada antes de continuar.",
      );
    const project = get(projectId);
    const catalog = project.catalog;
    if (
      project.id !== projectId ||
      (catalog && catalog.projectId !== projectId)
    )
      throw new NoteError("El catálogo no está disponible.");
    if (
      action.kind === "photo-slip" ||
      action.kind === "withdraw-photo-account"
    ) {
      if (!project.familyLocal)
        throw new NoteError(
          "Elige un proyecto con fotos familiares aceptadas.",
        );
      // New words require an original that can still be verified. Withdrawals
      // must remain available on an edits-only recovery or a disconnected drive.
      if (
        action.kind === "photo-slip" &&
        action.slip.format === "heirloom-photo-account"
      ) {
        if (
          action.slip.projectId !== projectId ||
          !catalog?.clips.some(
            (c) => c.photo && c.sourceHash === action.slip.sourceHash,
          )
        )
          throw new NoteError(
            "Esta ficha corresponde a otra foto o a otro proyecto.",
          );
        try {
          if (
            !familyPreview(
              project.folderId,
              action.slip.sourceHash,
            ).type.startsWith("image/")
          )
            throw Error();
        } catch {
          throw new NoteError(
            "No pude comprobar la foto. Conecta el disco con el original aceptado y vuelve a intentarlo.",
          );
        }
      }
    }
    if (action.kind === "markVoice") {
      const source = catalog?.clips.find(
        (clip) => clip.sourceHash === action.mark.sourceHash,
      );
      if (
        !source ||
        project.mode === "fixture" ||
        project.evidence?.[source.clipId]?.provider === "fixture" ||
        Object.hasOwn(project.indexErrors ?? {}, source.clipId)
      )
        throw new NoteError(
          "La grabación ya no está disponible en el catálogo.",
        );
    }
    if (action.kind === "dismissAlbumEvent")
      checkAlbumDismissal(db, projectId, action);
    const next =
      action.kind === "dismissAlbumEvent"
        ? { ...state, dismissed: [...state.dismissed, action.id] }
        : applyYearChange(state, catalog, action);
    if (action.kind === "clarify" && action.reuseCredit === true) {
      const project = get(projectId);
      const current = next.contributions!.find(
        (e) => e.sourceHash === action.sourceHash,
      )!;
      const submitted = current.submittedCredit ?? current.credit;
      checkSubmittedCredit(project, action.sourceHash, submitted);
      const baseline = currentFolderCredits(db, project.folderId, [current])[
        current.sourceHash
      ];
      if (
        !action.expectedFolderCredit ||
        baseline !== action.expectedFolderCredit
      )
        throw new NoteError(
          "El crédito de la carpeta cambió en otro proyecto. Revisa el nombre para los proyectos nuevos y vuelve a editar.",
        );
      setFolderCredit(db, project.folderId, current, submitted);
    }
    if (action.kind === "clear") clearVoiceSuggestion(db, projectId);
    if (next === state) return revision;
    db.prepare(
      "INSERT OR REPLACE INTO memories(project,revision,data) VALUES (?,?,?)",
    ).run(projectId, revision + 1, JSON.stringify(next));
    return revision + 1;
  });
}

// Home needs just enough to explain and illustrate one idea. The label and
// evidence stay inside the owner's project, even when Home is enabled.
export function featuredYearIdea() {
  return readStore(root, (db) => {
    if (!db || !initialized(db)) return null;
    const featured = db.prepare(`
      SELECT project FROM memories
      WHERE json_valid(data) AND json_extract(data,'$.home') = 1 ORDER BY project
    `);
    for (const row of featured.iterate()) {
      try {
        const projectId = S.decodeUnknownSync(ProjectId)(row.project);
        const { revision, state } = readRow(projectId, db);
        if (!state.home) continue;
        const idea = matchingIdeas(
          state.entries,
          currentCatalog(projectId),
        ).find(
          (i) =>
            !state.dismissed.includes(i.id) &&
            !state.opened.includes(edition(i)),
        );
        if (idea)
          return {
            projectId,
            revision,
            id: idea.id,
            kind: idea.kind,
            years: idea.years,
            sources: [idea.sources[0], idea.sources.at(-1)!],
          };
      } catch {
        // A missing project or damaged note cannot stand in for another.
      }
    }
    return null;
  });
}

export function privateResponse<A>(
  operation: (signal: AbortSignal) => A | Promise<A>,
) {
  const request = getRequest();
  local(request);
  setResponseHeader("Cache-Control", "private, no-store");
  return Effect.runPromise(
    Effect.tryPromise({
      try: async () => ({
        ok: true as const,
        value: await operation(request.signal),
      }),
      catch: (error) =>
        error instanceof NoteError
          ? error.message
          : "No se pudo acceder a las notas privadas.",
    }).pipe(
      Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
    ),
  );
}

async function scanProjectDates(
  input: unknown,
  oneDay: boolean,
  signal?: AbortSignal,
) {
  const { projectId: id, after } = S.decodeUnknownSync(
    S.Struct({
      projectId: ProjectId,
      after: S.optionalKey(
        S.String.check(S.isPattern(/^[1-9][0-9]{0,3}\.[a-f0-9]{64}$/)),
      ),
    }),
    { onExcessProperty: "error" },
  )(typeof input === "string" ? { projectId: input } : input);
  const project = get(id);
  const notes = getYearNotes(id);
  const saved = new Map(notes.entries.map((n) => [n.sourceHash, n]));
  if (!project.catalog) throw new NoteError("El catálogo no está disponible.");
  const photos = project.catalog.clips
    .filter((clip) => clip.photo && (!oneDay || !clip.hasAudio))
    .map((clip) => clip.sourceHash);
  const wanted = new Set(
    photos.filter((source) => {
      const note = saved.get(source);
      return !note || (oneDay && isConfirmedNote(note));
    }),
  );
  if (project.archive?.originals === false)
    return { status: "not-included" as const };
  // A nonempty first batch can be disqualified while it is on screen.
  // An empty next batch must never validate candidates with new notes.
  if (after && oneDay && !wanted.size) return { status: "changed" as const };
  if (!wanted.size)
    return {
      status: "scanned" as const,
      candidates: [],
      revision: notes.revision,
      limited: false,
      checked: 0,
      next: undefined,
    };
  try {
    const review = await reviewJpegDates(
      sourceDirectory(project),
      wanted,
      hash([id, project.run.id, photos, oneDay ? notes.revision : "notes"]),
      after,
      signal,
    );
    const candidates = oneDay
      ? review.candidates.filter((c) => fitsNote(c, saved.get(c.sourceHash)))
      : review.candidates;
    return {
      status: "scanned" as const,
      ...review,
      candidates,
      revision: notes.revision,
    };
  } catch (error) {
    signal?.throwIfAborted();
    if (error instanceof DateReviewChanged)
      return { status: "changed" as const };
    return { status: "unavailable" as const };
  }
}

export const captureForDay = (input: unknown, signal?: AbortSignal) =>
  scanProjectDates(input, true, signal);

export async function captureDatesForProject(
  input: unknown,
  signal?: AbortSignal,
) {
  const scan = await scanProjectDates(input, false, signal);
  if (scan.status !== "scanned") return scan;
  const { revision: _revision, ...page } = scan;
  return {
    ...page,
    candidates: page.candidates.map(({ sourceHash, year, month, day }) => ({
      sourceHash,
      year,
      month,
      day,
    })),
  };
}

export async function privateYearDates(input: unknown) {
  const request = getRequest();
  local(request);
  setResponseHeader("Cache-Control", "private, no-store");
  try {
    return await captureDatesForProject(input, request.signal);
  } catch {
    throw new Error("No se pudieron consultar las fotos del proyecto.");
  }
}

// Only the local owner endpoint may resolve a private idea into public cuts.
// Hold the notebook read transaction until the guarded project save returns.
export async function approvePhotoFilm(input: unknown, signal?: AbortSignal) {
  const a = S.decodeUnknownSync(FilmApproval, { onExcessProperty: "error" })(
    input,
  );
  const stale = new NoteError(
    "La película o las notas cambiaron. Recarga y compara de nuevo.",
  );
  const unavailable = new NoteError(
    "No se pudo guardar la propuesta. Comprueba la versión anterior y la pista, recarga y compara de nuevo.",
  );
  const initial = get(a.projectId);
  const sha = initial.output?.receipt?.final.sha256;
  const first = choosingFirstFilm(initial);
  if (
    (!first && !sha) ||
    initial.revision !== a.revision ||
    (initial.output?.id ?? null) !== a.outputId ||
    initial.grid?.musicHash !== a.musicHash ||
    initial.run.id !== a.runId
  )
    throw stale;
  let verifyMovie: (() => string) | undefined, verifyMusic: () => string;
  try {
    const movie = a.outputId && mediaFile(initial, a.outputId);
    const music = mediaFile(initial, a.musicHash);
    if (!music || (!movie && !first)) throw unavailable;
    if (movie && sha) verifyMovie = await verifiedFile(movie, sha);
    verifyMusic = await verifiedFile(music, a.musicHash.split(".")[0]);
  } catch {
    throw unavailable;
  }
  let verifyOpening: (() => string) | undefined;
  if ("followup" in a) {
    const idea = reviewFollowup({ ...a.followup, projectId: a.projectId });
    if (!first || !idea || idea.review !== a.followup.review || idea.proposal)
      throw stale;
    try {
      const file = mediaFile(get(idea.openingId), idea.openingFilm.movieId);
      if (!file) throw unavailable;
      verifyOpening = await verifiedFile(file, idea.openingFilm.sha256);
    } catch {
      throw unavailable;
    }
  }
  let dayReview: Awaited<ReturnType<typeof verifyDayPhotos>> | undefined;
  const changedDay = new NoteError(
    "La selección del día cambió. Vuelve a buscar las fechas y revisa las fotos antes de aprobar.",
  );
  if ("day" in a) {
    if (
      initial.archive?.originals === false ||
      !initial.catalog ||
      a.clips.length !== a.positions.length ||
      new Set(a.clips).size !== a.clips.length ||
      new Set(a.positions).size !== a.positions.length
    )
      throw changedDay;
    const byId = new Map(initial.catalog.clips.map((c) => [c.clipId, c]));
    const requested = a.clips.map((id, i) => {
      const clip = byId.get(id);
      if (!clip?.photo || clip.hasAudio) throw changedDay;
      return { sourceHash: clip.sourceHash, position: a.positions[i] };
    });
    try {
      dayReview = await verifyDayPhotos(
        sourceDirectory(initial),
        requested,
        signal,
      );
    } catch {
      throw changedDay;
    }
  }
  // Re-read the notebook and project after the asynchronous file checks.
  // Approval may be the project's first notebook operation. The transaction
  // prevents a simultaneous date correction even when there were zero notes.
  const apply = (db: DatabaseSync) => {
    const { revision, state } = readRow(a.projectId, db);
    const p = get(a.projectId);
    if (
      revision !== a.notesRevision ||
      p.revision !== a.revision ||
      p.run.id !== a.runId ||
      first !== choosingFirstFilm(p) ||
      (p.output?.id ?? null) !== a.outputId ||
      p.output?.receipt?.final.sha256 !== sha ||
      !p.catalog ||
      hash(p.catalog) !== a.catalogHash ||
      (p.edl ?? p.stories?.[0]?.edl)?.catalogHash !== a.catalogHash ||
      p.grid?.musicHash !== a.musicHash ||
      p.catalog?.projectId !== a.projectId
    )
      throw stale;
    let sources: readonly string[];
    if ("day" in a && dayReview) {
      const notes = new Map(state.entries.map((n) => [n.sourceHash, n]));
      const eligible = dayReview.photos.filter((c) =>
        fitsNote(c, notes.get(c.sourceHash)),
      );
      const group = cameraDays(eligible).find((g) => g.day === a.day);
      if (!group || group.photos.length !== a.clips.length) throw changedDay;
      sources = group.photos.map((c) => c.sourceHash);
    } else if ("followup" in a) {
      const idea = checkFollowup(db, { ...a.followup, projectId: a.projectId });
      if (!first || idea.proposal) throw stale;
      sources = idea.photos.map((photo) => photo.sourceHash);
    } else if ("ideaId" in a) {
      const idea = matchingIdeas(state.entries, p.catalog).find(
        (i) => i.id === a.ideaId,
      );
      if (!idea || state.dismissed.includes(idea.id)) throw stale;
      sources = idea.sources;
    } else throw changedDay;
    const film = photoFilm(p, sources, a.slow);
    if (!film.acts) throw new NoteError(film.error);
    if (film.same) throw new NoteError("Ya es tu película actual.");
    const ids = sources.map(
      (hash) => p.catalog!.clips.find((c) => c.sourceHash === hash)!.clipId,
    );
    if (
      a.frames !== film.frames ||
      ids.length !== a.clips.length ||
      ids.some((id, i) => id !== a.clips[i])
    )
      throw stale;
    const missing = new NoteError(
      "No se puede leer una de las fotos. Recupera la copia de edición y vuelve a intentarlo. Tu montaje no ha cambiado.",
    );
    const verifyImages = film.preview.flat().map((shot) => {
      try {
        const clip = p.catalog!.clips.find((x) => x.clipId === shot.clipId)!;
        return photoInput(p, shot.clipId, shot.outFrame > clip.frames);
      } catch {
        throw missing;
      }
    });
    try {
      return saveReviewedEdit(
        p,
        () => {
          if ("followup" in a) {
            // Recheck the opening edition and story under the project write
            // lock while this transaction still holds both notebook revisions.
            checkFollowup(db, { ...a.followup, projectId: a.projectId });
            verifyOpening!();
          }
          verifyMovie?.();
          verifyMusic();
          try {
            dayReview?.recheck();
          } catch {
            throw changedDay;
          }
          try {
            for (const check of verifyImages) check();
          } catch {
            throw missing;
          }
        },
        { acts: film.acts },
        film.finish,
      );
    } catch (e) {
      if (e === missing || e === changedDay) throw e;
      throw unavailable;
    }
  };
  if (dayReview) return writeStore(root, apply);
  return readStore(root, (db) => {
    if (!db) throw stale;
    db.exec("BEGIN");
    return apply(db);
  });
}
