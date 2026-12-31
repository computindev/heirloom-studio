import { getRequest, setResponseHeader } from "@tanstack/react-start/server";
import { Effect, Schema as S } from "effect";
import {
  applyYearChange,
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
} from "../editorial/year-store";
import { get, root, sourceDirectory } from "../jobs/db";
import { reviewJpegDates } from "./year-capture.server";
import { local } from "./local.server";

function currentCatalog(id: string) {
  const catalog = get(id).catalog;
  if (!catalog || catalog.projectId !== id)
    throw new NoteError("El catálogo no está disponible.");
  return catalog;
}

export function getYearNotes(input: unknown) {
  const id = S.decodeUnknownSync(ProjectId)(input);
  const catalog = currentCatalog(id);
  const { revision, state } = readStore(root, (db) => readRow(id, db));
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
  return writeStore(root, (db) => {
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
