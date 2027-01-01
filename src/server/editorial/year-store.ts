import {
  closeSync,
  constants,
  fchmodSync,
  lstatSync,
  openSync,
  realpathSync,
} from "node:fs";
import type { FamilyEntry } from "../../family-contribution";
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

// Use the library's connection for both inserts. The registration callback
// runs synchronously in its ordinary transaction, including project views.
// A collision or failed insert must never replace an owner's notebook.
export function withRecoveryNotes<A>(
  root: string,
  db: DatabaseSync,
  id: string,
  entries: readonly YearNote[] | undefined,
  register: (insertNotes: () => void) => A,
  contributions?: readonly FamilyEntry[],
) {
  if (!entries?.length && !contributions?.length) return register(() => {});
  db.prepare("ATTACH DATABASE ? AS notebook").run(privateFile(root, true)!);
  try {
    return register(() => {
      db.exec(`CREATE TABLE IF NOT EXISTS notebook.memories${columns}`);
      db.prepare(
        "INSERT INTO notebook.memories(project,revision,data) VALUES (?,1,?)",
      ).run(
        id,
        JSON.stringify({
          ...emptyNotes,
          entries: entries ?? [],
          ...(contributions?.length ? { contributions } : {}),
        }),
      );
    });
  } finally {
    db.exec("DETACH DATABASE notebook");
  }
}
