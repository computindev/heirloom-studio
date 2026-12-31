import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { Chapter, ChapterFilm } from "../../chapters";
import { regular } from "../archive/files";
import { portableOutput, projectId } from "../archive/format";
import { hash } from "../editorial/bounds";
import { verifiedFile } from "../media/verified";
import { ChapterError, ensure, library } from "./store";

const missing =
  "Falta una película verificada o cambió su contenido. Recupera la copia original.";
const stale =
  "Una película cambió o tiene trabajo pendiente. Revisa sus exportaciones.";

function publication(
  id: string,
  row: Record<string, unknown> | undefined,
): ChapterFilm {
  try {
    const o = portableOutput(JSON.parse(String(row?.data)));
    ensure(o.id === row?.movie && o.revision === row.rev);
    return {
      projectId: id,
      revision: o.revision,
      movieId: o.id,
      sha256: o.receipt.final.sha256,
    };
  } catch {
    throw new ChapterError(missing);
  }
}

// The picker shows only verified receipt identities. Read the actual bytes
// once the owner selects a film, not for every movie in the library.
export function publishedChoices(work: string, id: string): ChapterFilm[] {
  return library(work, false, (db) => {
    projectId(id);
    const films: ChapterFilm[] = [];
    for (const row of db
      .prepare(
        "SELECT rev,movie,data FROM published_films WHERE project=? ORDER BY rev DESC, movie",
      )
      .iterate(id)) {
      try {
        films.push(publication(id, row));
      } catch {
        // A legacy receipt cannot stand in for a verified publication.
      }
    }
    return films;
  });
}

export function published(db: DatabaseSync, film: ChapterFilm) {
  const row = db
    .prepare(
      "SELECT rev,movie,data FROM published_films WHERE project=? AND rev=? AND movie=?",
    )
    .get(film.projectId, film.revision, film.movieId);
  ensure(publication(film.projectId, row).sha256 === film.sha256, missing);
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
