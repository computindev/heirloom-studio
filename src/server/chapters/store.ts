import { DatabaseSync } from "node:sqlite";
import { lstatSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { Schema as S } from "effect";
import { DecideChapter, LivingStory, type Chapter } from "../../chapters";
import { projectId } from "../archive/format";

export class ChapterError extends Error {}
export const strict = { onExcessProperty: "error" } as const;
export function ensure(
  ok: unknown,
  message = "La historia cambió. Vuelve a revisarla.",
): asserts ok {
  if (!ok) throw new ChapterError(message);
}

// Never propagate raw SQLite, filesystem or schema errors to the owner UI.
export function safe<T>(fn: () => T): T {
  try {
    return fn();
  } catch (e) {
    if (e instanceof ChapterError) throw e;
    throw new ChapterError(
      "No se pudo leer o guardar la historia. Comprueba los datos y el espacio disponible.",
    );
  }
}

export function library<T>(
  work: string,
  write: boolean,
  run: (db: DatabaseSync) => T,
) {
  return safe(() => {
    const path = join(work, "jobs.sqlite");
    ensure(realpathSync(path) === path && lstatSync(path).isFile());
    const db = new DatabaseSync(path, { readOnly: !write });
    try {
      db.exec("PRAGMA busy_timeout=5000");
      if (write)
        db.exec(`BEGIN IMMEDIATE;
        CREATE TABLE IF NOT EXISTS chapter_stories(project TEXT PRIMARY KEY, data TEXT NOT NULL)`);
      const value = run(db);
      if (write) db.exec("COMMIT");
      return value;
    } finally {
      db.close(); // Roll back on any failure.
    }
  });
}

const SavedStory = S.Struct({
  format: S.Literal(1),
  story: LivingStory,
  last: S.optionalKey(DecideChapter),
  expiredNotebookDismissal: S.optionalKey(S.Literal(true)),
  notebookCheck: S.optionalKey(S.String.check(S.isPattern(/^[a-f0-9]{64}$/))),
});
type Stored = typeof SavedStory.Type;

export function ordered(
  story: LivingStory,
  proposal: { first?: Chapter; next: Chapter } | undefined = story.proposal,
): readonly Chapter[] {
  const { chapters } = story;
  ensure(!chapters.length || chapters.length >= 2);
  if (proposal) ensure(!!proposal.first === !chapters.length);
  const films = proposal
    ? [...(proposal.first ? [proposal.first] : chapters), proposal.next]
    : chapters;
  ensure(!films.length || films[0].projectId === story.projectId);
  ensure(
    new Set(films.map((c) => c.projectId)).size === films.length,
    "Elige una película de otro proyecto para cada capítulo.",
  );
  return films;
}

export function read(db: DatabaseSync, id: string): Stored {
  projectId(id);
  const row =
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='chapter_stories'",
      )
      .get() &&
    db.prepare("SELECT data FROM chapter_stories WHERE project=?").get(id);
  if (!row)
    return { format: 1, story: { projectId: id, version: 0, chapters: [] } };
  const data = S.decodeUnknownSync(
    SavedStory,
    strict,
  )(JSON.parse(String(row.data)));
  const { story, last } = data;
  ensure(story.projectId === id && (!data.notebookCheck || story.proposal));
  if (data.expiredNotebookDismissal) ensure(last?.decision === "dismiss");
  if (last)
    ensure(
      last.projectId === id &&
        last.expectedVersion + 1 === story.version &&
        !story.proposal,
    );
  ordered(story);
  return data;
}

export function save(
  db: DatabaseSync,
  story: LivingStory,
  review: Pick<
    Stored,
    "last" | "notebookCheck" | "expiredNotebookDismissal"
  > = {},
) {
  db.prepare("INSERT OR REPLACE INTO chapter_stories VALUES(?,?)").run(
    story.projectId,
    JSON.stringify({ format: 1, story, ...review }),
  );
  return story;
}
