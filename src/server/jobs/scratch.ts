import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  realpathSync,
  rmdirSync,
  rmSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

const uuid = /^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/;

function signature(path: string, directory: boolean) {
  const file = lstatSync(path, { bigint: true, throwIfNoEntry: false });
  if (!file) return null;
  if (
    !(directory ? file.isDirectory() : file.isFile()) ||
    realpathSync(path) !== path
  )
    throw Error("Ruta de trabajo no disponible.");
  if (file.ino === 0n)
    throw Error("No se pudo identificar la carpeta de trabajo.");
  return [file.dev, file.ino, file.birthtimeNs].join("/");
}

// Scratch is private from its creation. The ledger binds the guard and work
// directory to the physical objects created by this worker. No directory scan.
export function createScratch(db: DatabaseSync, root: string, project: string) {
  const id = randomUUID();
  const parent = join(root, project);
  if (!uuid.test(project)) throw Error("Carpeta del proyecto no disponible.");
  mkdirSync(parent, { recursive: true, mode: 0o700 });
  signature(parent, true);
  const directory = join(parent, "tmp-" + id);
  const guard = join(directory, ".owner.sqlite");
  const path = join(directory, "work");
  mkdirSync(directory, { mode: 0o700 });
  let owner: DatabaseSync | undefined;
  try {
    mkdirSync(path, { mode: 0o700 });
    owner = new DatabaseSync(guard);
    if (
      owner.prepare("PRAGMA journal_mode=DELETE").get()?.journal_mode !==
      "delete"
    )
      throw Error("No se pudo reservar la carpeta de trabajo.");
    owner.exec("CREATE TABLE owner (id TEXT NOT NULL)");
    owner.prepare("INSERT INTO owner VALUES (?)").run(id);
    // A rollback-journal EXCLUSIVE transaction rejects other readers even if
    // this worker sleeps past its job lease. Process death releases the lock.
    owner.exec("BEGIN EXCLUSIVE");
    db.prepare("INSERT INTO job_scratch VALUES (?,?,?,?,?,?)").run(
      id,
      project,
      directory,
      signature(directory, true),
      signature(path, true),
      signature(guard, false),
    );
  } catch (error) {
    owner?.close();
    // No media has been staged before registration. Only remove the guard
    // and our empty directories if initialization fails.
    try {
      rmSync(guard, { force: true });
      rmdirSync(path);
      rmdirSync(directory);
    } catch {
      // Leave incomplete metadata in place if the volume is unavailable.
    }
    throw error;
  }
  return {
    path,
    release() {
      owner.close();
      retire(db, root, id);
    },
  };
}

function retire(db: DatabaseSync, root: string, id: string) {
  try {
    const row = db.prepare("SELECT * FROM job_scratch WHERE id=?").get(id);
    if (
      !row ||
      !uuid.test(id) ||
      typeof row.project !== "string" ||
      !uuid.test(row.project)
    )
      return;
    const directory = join(root, row.project, "tmp-" + id);
    if (row.directory !== directory) return;
    const container = signature(directory, true);
    if (container !== null) {
      if (container !== row.container) return;
      const path = join(directory, "work");
      const guard = join(directory, ".owner.sqlite");
      const lock = signature(guard, false);
      if (lock !== null) {
        if (lock !== row.guard) return;
        const observer = new DatabaseSync(guard, { readOnly: true });
        try {
          if (observer.prepare("SELECT id FROM owner").get()?.id !== id) return;
        } finally {
          observer.close();
        }
      }
      // A registered owner never reacquires this lock. Once its guard can
      // be read, concurrent collectors can only retire the same directory.
      // Large unlinks must not block other workers' jobs.sqlite heartbeats.
      const work = signature(path, true);
      if (work !== null) {
        if (lock === null || work !== row.work) return;
        rmSync(path, { recursive: true, force: true });
      }
      if (lock !== null && signature(guard, false) === row.guard)
        unlinkSync(guard);
      // Unexpected siblings never belong to the work directory.
      rmdirSync(directory);
    }
    db.prepare("DELETE FROM job_scratch WHERE id=?").run(id);
  } catch {
    // Live lock, changed path, or transient filesystem failure. Preserve the
    // ownership record so a subsequent restart can retry remaining work.
  }
}

export function reclaimScratch(db: DatabaseSync, root: string) {
  for (const { id } of db.prepare("SELECT id FROM job_scratch").all())
    if (typeof id === "string") retire(db, root, id);
}
