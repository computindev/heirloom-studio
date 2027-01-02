import { createHash, randomUUID } from "node:crypto";
import { realpathSync, lstatSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { privateDatabaseFile } from "../private-database";

import { maxPairBytes } from "./two-recordings";
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
export const pairDigest = (bytes: Uint8Array) =>
  createHash("sha256").update(bytes).digest("hex");

function shelf<T>(
  root: string,
  write: boolean,
  empty: T,
  run: (db: DatabaseSync) => T,
  timeout = 250,
): T {
  const path = privateDatabaseFile(root, "private-pairs.sqlite", write);
  if (!path) return empty;
  // A playback lookup also serves local receivers. Bound its lock wait.
  const db = new DatabaseSync(path, {
    readOnly: !write,
    timeout: write ? 5000 : timeout,
  });
  try {
    if (write) {
      db.exec(`PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS pairs (
          number INTEGER PRIMARY KEY AUTOINCREMENT,
          id TEXT UNIQUE NOT NULL, sha256 TEXT UNIQUE NOT NULL,
          frames INTEGER NOT NULL, film BLOB NOT NULL
        );
        CREATE TABLE IF NOT EXISTS shelf_state (
          singleton INTEGER PRIMARY KEY CHECK(singleton = 1), latest TEXT NOT NULL
        )`);
    } else if (
      !db
        .prepare(
          "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='pairs'",
        )
        .get()
    )
      return empty;
    return run(db);
  } finally {
    db.close();
  }
}

type Summary = { number: number; id: string; frames: number };
export function listPairs(root: string) {
  return shelf<Summary[]>(
    root,
    false,
    [],
    (db) =>
      db
        .prepare("SELECT number,id,frames FROM pairs ORDER BY number DESC")
        .all() as Summary[],
  );
}

// The TV host reads only the pin when polling a permission. Never wait
// behind a long Studio write while other screens are playing.
export type PairPin = Summary & { sha256: string };
export function pairPins(root: string, id?: string) {
  return shelf<PairPin[]>(
    root,
    false,
    [],
    (db) => {
      const select = "SELECT number,id,frames,sha256 FROM pairs ";
      return (
        id
          ? db.prepare(select + "WHERE id=?").all(id)
          : db.prepare(select + "ORDER BY number DESC").all()
      ) as PairPin[];
    },
    10,
  );
}

export function readPair(root: string, id: string) {
  if (!uuid.test(id)) throw Error();
  return shelf(root, false, undefined, (db) => {
    const row = db
      .prepare(
        "SELECT number,id,sha256,frames,film FROM pairs WHERE id=? AND length(film) BETWEEN 1 AND ?",
      )
      .get(id, maxPairBytes);
    if (!row) return;
    const { film, sha256, frames } = row;
    if (
      !(film instanceof Uint8Array) ||
      typeof sha256 !== "string" ||
      typeof frames !== "number" ||
      pairDigest(film) !== sha256
    )
      throw Error();
    return { id, sha256, frames, number: row.number, bytes: film };
  });
}

// A single change token, with no record of deleted speech, IDs or hashes.
function lastRemoval(db: DatabaseSync) {
  const value = db
    .prepare("SELECT latest FROM shelf_state WHERE singleton=1")
    .get()?.latest;
  if (value === undefined) return "";
  if (typeof value !== "string" || !uuid.test(value)) throw Error();
  return value;
}

export function removalStamp(root: string) {
  return shelf(root, false, "", (db) =>
    db
      .prepare(
        "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='shelf_state'",
      )
      .get()
      ? lastRemoval(db)
      : "",
  );
}

export function removePair(root: string, id: string) {
  if (!uuid.test(id)) throw Error();
  return shelf(root, true, undefined, (db) => {
    db.exec("BEGIN IMMEDIATE");
    const { changes } = db.prepare("DELETE FROM pairs WHERE id=?").run(id);
    if (changes)
      db.prepare(
        "INSERT OR REPLACE INTO shelf_state(singleton,latest) VALUES (1,?)",
      ).run(randomUUID());
    db.exec("COMMIT");
    return !!changes;
  });
}

export function storePair(
  root: string,
  bytes: Uint8Array,
  sha256: string,
  frames: number,
  recheck: (removal: string) => void,
) {
  if (
    !bytes.length ||
    bytes.length > maxPairBytes ||
    pairDigest(bytes) !== sha256
  )
    throw Error();
  return shelf(root, true, "", (db) => {
    // Reserve both sources of permission for the final check and commit.
    // The Finder's existing connections can still read while these locks are held.
    const jobs = join(root, "jobs.sqlite");
    const notes = privateDatabaseFile(root, "private-years.sqlite", false);
    if (!notes || realpathSync(jobs) !== jobs || !lstatSync(jobs).isFile())
      throw Error();
    db.prepare("ATTACH DATABASE ? AS catalog").run(jobs);
    db.prepare("ATTACH DATABASE ? AS notebook").run(notes);
    db.exec("BEGIN IMMEDIATE");
    db.prepare(
      "INSERT INTO pairs(id,sha256,frames,film) VALUES(?,?,?,?) ON CONFLICT(sha256) DO NOTHING",
    ).run(randomUUID(), sha256, frames, bytes);
    const row = db
      .prepare(
        "SELECT id,frames,film FROM pairs WHERE sha256=? AND length(film)=?",
      )
      .get(sha256, bytes.length);
    if (
      !row ||
      typeof row.id !== "string" ||
      row.frames !== frames ||
      !(row.film instanceof Uint8Array) ||
      pairDigest(row.film) !== sha256
    )
      throw Error();
    recheck(lastRemoval(db));
    db.exec("COMMIT");
    return row.id;
  });
}
