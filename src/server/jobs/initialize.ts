import type { DatabaseSync } from "node:sqlite";

// The web server and worker can start together on a new database. SQLite
// may return BUSY immediately when both readers try to switch journals.
// Reissue only this idempotent startup operation, never an editing command.
export function initializeJobs(db: DatabaseSync) {
  const until = performance.now() + 5000;
  db.exec("PRAGMA busy_timeout=100");
  const wait = new Int32Array(new SharedArrayBuffer(4));
  let delay = 10;
  for (;;) {
    try {
      db.exec("PRAGMA journal_mode=WAL");
      break;
    } catch (error) {
      const remaining = until - performance.now();
      if (
        remaining <= 0 ||
        !(error instanceof Error) ||
        !("errcode" in error) ||
        typeof error.errcode !== "number" ||
        (error.errcode & 255) !== 5
      )
        throw error;
      Atomics.wait(wait, 0, 0, Math.min(delay, remaining));
      delay = Math.min(delay * 2, 100);
    }
  }
  db.exec(`PRAGMA busy_timeout=5000;
CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT);
CREATE TABLE IF NOT EXISTS commands(id TEXT PRIMARY KEY,signature TEXT,receipt TEXT);
CREATE TABLE IF NOT EXISTS voice_intake(id TEXT PRIMARY KEY,signature TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS revisions(project TEXT,rev INTEGER,data TEXT,PRIMARY KEY(project,rev));
CREATE TABLE IF NOT EXISTS published_films(
  project TEXT,rev INTEGER,movie TEXT,data TEXT,
  PRIMARY KEY(project,rev,movie)
);
CREATE TABLE IF NOT EXISTS job_scratch(
  id TEXT PRIMARY KEY,project TEXT,directory TEXT,container TEXT,work TEXT,guard TEXT
);
CREATE TABLE IF NOT EXISTS owner_captions(
  project TEXT NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL, artifact TEXT NOT NULL, sha256 TEXT NOT NULL,
  generation INTEGER NOT NULL, frames INTEGER NOT NULL, track TEXT,
  PRIMARY KEY(project,revision,artifact,sha256)
);
CREATE TABLE IF NOT EXISTS recovery_stages(project TEXT PRIMARY KEY,pid INTEGER,data TEXT);
CREATE TABLE IF NOT EXISTS runs(id TEXT PRIMARY KEY,data TEXT);`);
}
