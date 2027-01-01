import { DatabaseSync } from "node:sqlite";
import { Schema as S } from "effect";
import { Chapter } from "../chapters";
import {
  captionProblem,
  maxCaptionLines,
  maxCaptionText,
  type CaptionEdition,
  type OwnerCaptionChange,
  type OwnerCaptionState,
} from "../owner-caption-track";
import { portableOutput } from "./archive/format";
import { published, verify } from "./chapters/films";
import { regular } from "./archive/files";
import { root } from "./jobs/db";

const editionSchema = S.Struct({
  projectId: Chapter.fields.projectId,
  revision: Chapter.fields.revision,
  artifactId: Chapter.fields.movieId,
  sha256: Chapter.fields.sha256,
});
const cue = S.Struct({
  inFrame: S.Natural,
  outFrame: S.Natural,
  text: S.String.check(S.isBetweenLength(1, maxCaptionText)),
});
const trackSchema = S.Struct({
  cues: S.Array(cue).check(S.isBetweenLength(1, maxCaptionLines)),
  language: S.optionalKey(S.Literals(["en", "es"])),
});
const changeSchema = S.Struct({
  edition: editionSchema,
  generation: S.Natural,
  track: S.NullOr(trackSchema),
});
const strict = { onExcessProperty: "error" } as const;
export class CaptionError extends Error {}
const changed =
  "La película cambió o dejó de estar verificada. Vuelve a la vista previa.";
const conflict =
  "La pista cambió en otra pestaña. Vuelve a abrir la pista guardada para ver la última versión.";

function coordinates(e: CaptionEdition) {
  return [e.projectId, e.revision, e.artifactId, e.sha256] as const;
}
// For owners validating several publications in one read transaction.
// Callers must check the matching publication before reading its track.
export function storedOwnerCaptions(
  db: DatabaseSync,
  e: CaptionEdition,
): OwnerCaptionState {
  const row = db
    .prepare(
      `SELECT generation,frames,track FROM owner_captions
    WHERE project=? AND revision=? AND artifact=? AND sha256=?`,
    )
    .get(...coordinates(e));
  if (!row) return { generation: 0, track: null };
  if (
    !Number.isSafeInteger(row.generation) ||
    Number(row.generation) < 1 ||
    !Number.isSafeInteger(row.frames) ||
    Number(row.frames) < 1
  )
    throw new CaptionError("No se pudo leer la pista local.");
  const track =
    row.track === null
      ? null
      : S.decodeUnknownSync(trackSchema, strict)(JSON.parse(String(row.track)));
  if (track && captionProblem(track.cues, Number(row.frames)))
    throw new CaptionError("No se pudo leer la pista local.");
  return { generation: Number(row.generation), track };
}

// Hash outside the SQLite transaction. Recheck the file and publication inside
// the snapshot used for the read or compare-and-swap.
async function withEdition<T>(
  e: CaptionEdition,
  write: boolean,
  fn: (db: DatabaseSync) => T,
) {
  const film = {
    projectId: e.projectId,
    revision: e.revision,
    movieId: e.artifactId,
    sha256: e.sha256,
  };
  const check = await verify(root, [film]).catch(() => {
    throw new CaptionError(changed);
  });
  const db = new DatabaseSync(await regular(root, "jobs.sqlite"), {
    readOnly: !write,
  });
  try {
    db.exec("PRAGMA busy_timeout=5000");
    db.exec(write ? "BEGIN IMMEDIATE" : "BEGIN");
    try {
      if (!db.prepare("SELECT 1 FROM projects WHERE id=?").get(e.projectId))
        throw Error();
      published(db, film);
    } catch {
      throw new CaptionError(changed);
    }
    const result = fn(db);
    try {
      check();
    } catch {
      throw new CaptionError(changed);
    }
    db.exec("COMMIT");
    return result;
  } finally {
    db.close();
  }
}

// Owner-side consumers, including a future explicitly approved grant, must
// supply all four identifiers. Historical reads never substitute a newer edit.
export async function readOwnerCaptionTrack(
  edition: CaptionEdition,
): Promise<OwnerCaptionState> {
  const e = S.decodeUnknownSync(editionSchema, strict)(edition);
  return withEdition(e, false, (db) => storedOwnerCaptions(db, e));
}

export async function writeOwnerCaptionTrack(
  input: OwnerCaptionChange,
): Promise<OwnerCaptionState> {
  const { edition, generation, track } = S.decodeUnknownSync(
    changeSchema,
    strict,
  )(input);
  return withEdition(edition, true, (db) => {
    // Read publication metadata under the same lock as the generation check.
    // Catalog transcripts and other private project content stay out of this read.
    const row = db
      .prepare(
        `SELECT json_extract(data,'$.output') AS output FROM projects
      WHERE id=? AND json_extract(data,'$.id')=id AND json_extract(data,'$.revision')=?
      AND json_extract(data,'$.edl.revision')=json_extract(data,'$.revision')
      AND json_extract(data,'$.edl.fps')=30 AND json_extract(data,'$.run.status')='succeeded'
      AND abs(json_extract(data,'$.edl.durationFrames')-json_extract(data,'$.output.frames'))<=1`,
      )
      .get(edition.projectId, edition.revision);
    if (!row) throw new CaptionError(changed);
    const output = portableOutput(JSON.parse(String(row.output)));
    if (
      output.id !== edition.artifactId ||
      output.revision !== edition.revision ||
      output.receipt.final.sha256 !== edition.sha256
    )
      throw new CaptionError(changed);
    const { frames } = output;
    if (track) {
      const problem = captionProblem(track.cues, frames);
      if (problem) throw new CaptionError(problem);
    }
    if (storedOwnerCaptions(db, edition).generation !== generation)
      throw new CaptionError(conflict);
    const next = generation + 1;
    // Keep a text-free tombstone so a tab opened before creation or deletion
    // cannot recreate the track with an obsolete generation.
    db.prepare(
      `INSERT INTO owner_captions(project,revision,artifact,sha256,generation,frames,track)
      VALUES(?,?,?,?,?,?,?) ON CONFLICT(project,revision,artifact,sha256) DO UPDATE SET
      generation=excluded.generation, frames=excluded.frames, track=excluded.track`,
    ).run(
      ...coordinates(edition),
      next,
      frames,
      track ? JSON.stringify(track) : null,
    );
    return { generation: next, track };
  });
}
