import {
  closeSync,
  constants,
  existsSync,
  fchmodSync,
  openSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { Effect, Schema as S } from "effect";
import {
  applyYearChange,
  decodeNotes,
  edition,
  emptyNotes,
  matchingIdeas,
  NoteError,
  ProjectId,
  readUpdate,
} from "../editorial/years";
import { get, inside, root, sourceDirectory } from "../jobs/db";
import { reviewJpegDates } from "./year-capture.server";
import { local } from "./local.server";

const path = join(root, "private-years.sqlite");
function useStore<A>(write: boolean, run: (db: DatabaseSync) => A) {
  if (write) {
    const fd = openSync(
      path,
      constants.O_CREAT | constants.O_RDWR | constants.O_NOFOLLOW,
      0o600,
    );
    try {
      fchmodSync(fd, 0o600);
    } finally {
      closeSync(fd);
    }
  }
  const db = new DatabaseSync(inside(root, path), { readOnly: !write });
  try {
    db.exec("PRAGMA busy_timeout=5000");
    if (write)
      db.exec(`
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS memories(
        project TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL
      );
      BEGIN IMMEDIATE;
    `);
    const result = run(db);
    if (write) db.exec("COMMIT");
    return result;
  } finally {
    // SQLite rolls back an uncommitted update on close.
    db.close();
  }
}

// A process can stop after creating the private file but before its first table.
function initialized(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='memories'",
    )
    .get();
}
function readRow(projectId: string, db?: DatabaseSync) {
  const row =
    db &&
    initialized(db) &&
    db
      .prepare("SELECT revision,data FROM memories WHERE project=?")
      .get(projectId);
  if (!row) return { revision: 0, state: emptyNotes };
  try {
    return {
      revision: S.decodeUnknownSync(S.Natural)(row.revision),
      state: decodeNotes(JSON.parse(String(row.data))),
    };
  } catch {
    throw new NoteError(
      "No se pudieron leer las notas guardadas. Se conservaron sin cambios.",
    );
  }
}
function currentCatalog(id: string) {
  const catalog = get(id).catalog;
  if (!catalog || catalog.projectId !== id)
    throw new NoteError("El catálogo no está disponible.");
  return catalog;
}

export function getYearNotes(input: unknown) {
  const id = S.decodeUnknownSync(ProjectId)(input);
  const catalog = currentCatalog(id);
  const { revision, state } = existsSync(path)
    ? useStore(false, (db) => readRow(id, db))
    : readRow(id);
  return {
    revision,
    entries: state.entries,
    home: state.home,
    discarded: state.dismissed.length,
    ideas: matchingIdeas(state.entries, catalog).filter(
      (i) => !state.dismissed.includes(i.id),
    ),
  };
}

export function editYears(input: unknown) {
  const { projectId, expectedRevision, action } = readUpdate(input);
  return useStore(true, (db) => {
    const { revision, state } = readRow(projectId, db);
    if (expectedRevision !== revision)
      throw new NoteError(
        "Las notas cambiaron en otra pestaña. Recarga antes de continuar.",
      );
    const next = applyYearChange(state, currentCatalog(projectId), action);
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
  if (!existsSync(path)) return null;
  return useStore(false, (db) => {
    if (!initialized(db)) return null;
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

export function privateResponse<A>(operation: () => A) {
  local(getRequest());
  setResponseHeader("Cache-Control", "private, no-store");
  return Effect.runSync(
    Effect.try({
      try: () => ({ ok: true as const, value: operation() }),
      catch: (error) =>
        error instanceof NoteError
          ? error.message
          : "No se pudo acceder a las notas privadas.",
    }).pipe(
      Effect.catch((error) => Effect.succeed({ ok: false as const, error })),
    ),
  );
}

export async function captureDatesForProject(
  input: unknown,
  signal?: AbortSignal,
) {
  const id = S.decodeUnknownSync(ProjectId)(input);
  const project = get(id);
  const notes = getYearNotes(id);
  const saved = new Set(notes.entries.map((n) => n.sourceHash));
  const wanted = new Set(
    project
      .catalog!.clips.filter((c) => c.photo && !saved.has(c.sourceHash))
      .map((c) => c.sourceHash),
  );
  try {
    return await reviewJpegDates(sourceDirectory(project), wanted, signal);
  } catch {
    return { candidates: [], limited: false };
  }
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
