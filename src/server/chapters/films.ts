import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Chapter, ChapterFilm } from "../../chapters";
import type { Project } from "../../schemas/commands";
import { regular } from "../archive/files";
import { portableOutput, projectId } from "../archive/format";
import { hash } from "../editorial/bounds";
import { verifiedFile } from "../media/verified";
import { ChapterError, ensure, library } from "./store";

const missing =
  "Falta una película verificada o cambió su contenido. Recupera la copia original.";
const stale =
  "Una película cambió o tiene trabajo pendiente. Revisa sus exportaciones.";

function publication(id: string, output: Project["output"]) {
  const o = portableOutput(output);
  const film: ChapterFilm = {
    projectId: id,
    revision: o.revision,
    movieId: o.id,
    sha256: o.receipt.final.sha256,
  };
  return { film, output: o };
}

function table(db: DatabaseSync, name: string) {
  return db
    .prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?")
    .get(name);
}

// Older libraries have no ledger, or only entries made since the upgrade.
// Project only the publication fields. Never write a migration or accept a
// draft as an export. A ledger record wins even if its receipt is damaged.
function* legacy(db: DatabaseSync, id: string) {
  const fields = `json_extract(data, '$.revision') AS revision,
    json_extract(data, '$.output', '$.history', '$.archive.films') AS films`;
  const completed = `json_extract(data, '$.id')=? AND
    json_extract(data, '$.run.status')='succeeded' AND
    json_extract(data, '$.edl.revision')=json_extract(data, '$.revision')`;
  const previous = table(db, "revisions")
    ? ` UNION ALL SELECT ${fields} FROM revisions WHERE project=? AND ${completed}
      AND rev=json_extract(data, '$.revision')`
    : "";
  const rows = db.prepare(
    `SELECT ${fields} FROM projects WHERE id=? AND ${completed}${previous}`,
  );
  for (const row of rows.iterate(id, id, ...(previous ? [id, id] : []))) {
    const [output, history, archive] = JSON.parse(String(row.films));
    for (const candidate of [
      ...(output?.revision === row.revision ? [output] : []),
      ...(Array.isArray(history) ? history : []),
      ...(Array.isArray(archive) ? archive : []),
    ]) {
      if (!candidate?.receipt || candidate.revision > Number(row.revision))
        continue;
      try {
        yield publication(id, candidate);
      } catch {
        // A legacy receipt must still pass the ordinary publication checks.
      }
    }
  }
}

function recorded(id: string, row: Record<string, unknown>) {
  try {
    const value = publication(id, JSON.parse(String(row.data)));
    ensure(value.film.movieId === row.movie && value.film.revision === row.rev);
    return value;
  } catch {
    throw new ChapterError(missing);
  }
}

// The picker shows only verified receipt identities. Read the actual bytes
// once the owner selects a film, not for every movie in the library.
export function publishedChoices(work: string, id: string): ChapterFilm[] {
  return library(work, false, (db) => {
    projectId(id);
    db.exec("BEGIN");
    const films: ChapterFilm[] = [];
    const seen = new Set<string>();
    if (table(db, "published_films")) {
      for (const row of db
        .prepare("SELECT rev,movie,data FROM published_films WHERE project=?")
        .iterate(id)) {
        seen.add(row.rev + "-" + row.movie);
        try {
          films.push(recorded(id, row).film);
        } catch {
          // Incompatible publication.
        }
      }
    }
    for (const { film } of legacy(db, id)) {
      const key = film.revision + "-" + film.movieId;
      if (seen.has(key)) continue;
      seen.add(key);
      films.push(film);
    }
    return films.sort(
      (a, b) => b.revision - a.revision || a.movieId.localeCompare(b.movieId),
    );
  });
}

export function published(db: DatabaseSync, film: ChapterFilm) {
  const { projectId, revision, movieId, sha256 } = film;
  const row =
    table(db, "published_films") &&
    db
      .prepare(
        "SELECT rev,movie,data FROM published_films WHERE project=? AND rev=? AND movie=?",
      )
      .get(projectId, revision, movieId);
  if (row) {
    const entry = recorded(projectId, row);
    ensure(entry.film.sha256 === sha256, missing);
    return entry.output;
  }
  for (const { film: prior, output } of legacy(db, projectId)) {
    if (prior.revision === revision && prior.movieId === movieId) {
      ensure(prior.sha256 === sha256, missing);
      return output;
    }
  }
  throw new ChapterError(missing);
}

// Pin all current edits while the owner reviews the proposal. A prior chapter
// can refer to a historical output, even one absent from the comparison menu.
export function previewId(
  db: DatabaseSync,
  version: number,
  films: readonly Chapter[],
) {
  const current = db.prepare(`SELECT json_extract(data, '$.run.id') AS run,
    json_extract(data, '$.output') AS output,
    json_extract(data, '$.revision') AS rev
    FROM projects WHERE id=? AND json_extract(data, '$.id')=id
    AND json_extract(data, '$.run.status')='succeeded'
    AND json_extract(data, '$.proposal') IS NULL
    AND json_extract(data, '$.edl.revision')=json_extract(data, '$.revision')`);
  const edits = films.map((film, index) => {
    published(db, film);
    const row = current.get(film.projectId);
    ensure(row && typeof row.run === "string" && row.run, stale);
    const o = portableOutput(JSON.parse(String(row.output)));
    ensure(row.rev === o.revision && o.revision >= film.revision, stale);
    if (index === films.length - 1)
      ensure(
        o.id === film.movieId &&
          o.revision === film.revision &&
          o.receipt.final.sha256 === film.sha256,
        stale,
      );
    return [row.rev, row.run, o.id, o.receipt.final.sha256];
  });
  return hash([version, films, edits]);
}

// Keep the hash outside the write lock and recheck every movie at commit.
export async function verify(work: string, films: readonly ChapterFilm[]) {
  const checks: (() => string)[] = [];
  try {
    for (const film of films) {
      const path = await regular(
        work,
        join(film.projectId, "artifacts", film.movieId),
      );
      checks.push(await verifiedFile(path, film.sha256));
    }
  } catch {
    throw new ChapterError(missing);
  }
  return () => {
    try {
      return checks.map((check) => check())[0];
    } catch {
      throw new ChapterError(missing);
    }
  };
}
