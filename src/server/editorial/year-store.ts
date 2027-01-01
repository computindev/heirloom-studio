import {
  closeSync,
  constants,
  fchmodSync,
  lstatSync,
  openSync,
  realpathSync,
} from "node:fs";
import type { PhotoAccountRecord } from "../../photo-accounts";
import { familyCredit, type FamilyEntry } from "../../family-contribution";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Schema as S } from "effect";
import { decodeNotes, emptyNotes, NoteError, type YearNote } from "./years";

// This module is also used by the offline archive tool. Never initialize a
// library or load the web server when inspecting an existing notebook.
function privateFile(root: string, write: boolean) {
  const path = join(root, "private-years.sqlite");
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (!stat && !write) return;
  if (stat && (!stat.isFile() || stat.nlink !== 1))
    throw new NoteError("El archivo de notas no es válido.");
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
  if (realpathSync(path) !== path)
    throw new NoteError("La ruta de notas no es válida.");
  return path;
}

const columns =
  "(project TEXT PRIMARY KEY, revision INTEGER NOT NULL, data TEXT NOT NULL)";
export function readStore<A>(root: string, run: (db?: DatabaseSync) => A) {
  const path = privateFile(root, false);
  if (!path) return run();
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    db.exec("PRAGMA busy_timeout=5000");
    return run(db);
  } finally {
    db.close();
  }
}

export function writeStore<A>(root: string, run: (db: DatabaseSync) => A) {
  const db = new DatabaseSync(privateFile(root, true)!);
  try {
    db.exec(`
      PRAGMA busy_timeout=5000;
      PRAGMA secure_delete=ON;
      CREATE TABLE IF NOT EXISTS memories${columns};
      BEGIN IMMEDIATE;
    `);
    const result = run(db);
    db.exec("COMMIT");
    return result;
  } finally {
    // SQLite rolls back an uncommitted update on close.
    db.close();
  }
}

// A process can stop after creating the private file but before its first table.
export function initialized(db: DatabaseSync) {
  return db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='memories'",
    )
    .get();
}
export function readRow(projectId: string, db?: DatabaseSync) {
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

export function clearVoiceSuggestion(db: DatabaseSync, projectId: string) {
  if (
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='voice_suggestion'",
      )
      .get()
  )
    db.prepare(
      "UPDATE voice_suggestion SET project=NULL,catalog=NULL,dismissed=NULL,version=version+1 WHERE project=?",
    ).run(projectId);
}

const creditTable = "family_credit_overrides";
function hasFolderCredits(db: DatabaseSync, schema: "main" | "notebook") {
  return db
    .prepare(
      `SELECT 1 FROM ${schema}.sqlite_schema WHERE type='table' AND name=?`,
    )
    .get(creditTable);
}

// The only cross-project field is the active name for this exact submitted claim.
export function applyFolderCredits(
  db: DatabaseSync | undefined,
  schema: "main" | "notebook",
  folderId: string,
  entries: readonly FamilyEntry[] | undefined,
) {
  if (!entries?.length || !db || !hasFolderCredits(db, schema)) return entries;
  const lookup = db.prepare(
    `SELECT credit FROM ${schema}.family_credit_overrides WHERE folder=? AND source_hash=? AND submitted_credit=?`,
  );
  return entries.map((entry) => {
    const submitted = entry.submittedCredit ?? entry.credit;
    const row = lookup.get(folderId, entry.sourceHash, submitted);
    if (!row) return entry;
    return {
      ...entry,
      credit: S.decodeUnknownSync(familyCredit)(row.credit),
      submittedCredit: submitted,
    };
  });
}

// A project's private edits cannot serve as the baseline for another
// project. Reconstruct that baseline from the submitted names first.
export function currentFolderCredits(
  db: DatabaseSync | undefined,
  folderId: string,
  entries: readonly FamilyEntry[],
): Record<string, string> {
  const claims = entries.map((e) => ({
    sourceHash: e.sourceHash,
    credit: e.submittedCredit ?? e.credit,
    context: "",
  }));
  const effective = applyFolderCredits(db, "main", folderId, claims) ?? [];
  return Object.fromEntries(effective.map((e) => [e.sourceHash, e.credit]));
}

export function setFolderCredit(
  db: DatabaseSync,
  folderId: string,
  entry: FamilyEntry,
  submitted: string,
) {
  if (entry.credit === submitted) {
    if (hasFolderCredits(db, "main"))
      db.prepare(
        "DELETE FROM family_credit_overrides WHERE folder=? AND source_hash=? AND submitted_credit=?",
      ).run(folderId, entry.sourceHash, submitted);
    return;
  }
  db.exec(`CREATE TABLE IF NOT EXISTS family_credit_overrides(
    folder TEXT NOT NULL, source_hash TEXT NOT NULL, submitted_credit TEXT NOT NULL, credit TEXT NOT NULL,
    PRIMARY KEY(folder,source_hash,submitted_credit))`);
  db.prepare(
    `INSERT INTO family_credit_overrides VALUES(?,?,?,?)
    ON CONFLICT(folder,source_hash,submitted_credit) DO UPDATE SET credit=excluded.credit`,
  ).run(folderId, entry.sourceHash, submitted, entry.credit);
}

// Use the library's connection for both inserts. The registration callback
// runs synchronously in its ordinary transaction, including project views.
// A collision or failed insert must never replace an owner's notebook.
export function withRecoveryNotes<A>(
  root: string,
  db: DatabaseSync,
  id: string,
  entries: readonly YearNote[] | undefined,
  register: (insertNotes: () => void) => A,
  family: {
    contributions?: readonly FamilyEntry[];
    photoAccounts?: readonly PhotoAccountRecord[];
  } = {},
  resolveCredits?: (
    attached?: DatabaseSync,
  ) => readonly FamilyEntry[] | undefined,
) {
  const { contributions, photoAccounts } = family;
  if (!entries?.length && !contributions?.length && !photoAccounts?.length)
    return register(() => {
      resolveCredits?.();
    });
  db.prepare("ATTACH DATABASE ? AS notebook").run(privateFile(root, true)!);
  try {
    return register(() => {
      const credits = resolveCredits ? resolveCredits(db) : contributions;
      db.exec(`CREATE TABLE IF NOT EXISTS notebook.memories${columns}`);
      db.prepare(
        "INSERT INTO notebook.memories(project,revision,data) VALUES (?,1,?)",
      ).run(
        id,
        JSON.stringify({
          ...emptyNotes,
          entries: entries ?? [],
          ...(credits?.length ? { contributions: credits } : {}),
          ...(photoAccounts?.length && { photoAccounts }),
        }),
      );
    });
  } finally {
    db.exec("DETACH DATABASE notebook");
  }
}
