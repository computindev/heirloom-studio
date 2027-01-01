import { beforeEach, afterEach, expect, test } from "vitest";
import { execFile, spawn } from "node:child_process";
import { promisify } from "node:util";
import { once } from "node:events";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { initializeJobs } from "../src/server/jobs/initialize";
import { createScratch, reclaimScratch } from "../src/server/jobs/scratch";

let root: string, project: string, db: DatabaseSync;
beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "hs-scratch-")));
  project = randomUUID();
  mkdirSync(join(root, project));
  db = new DatabaseSync(join(root, "jobs.sqlite"));
  initializeJobs(db);
});
afterEach(() => {
  db.close();
  rmSync(root, { recursive: true, force: true });
});

test("a hard stop releases only that worker's private directory on restart", async () => {
  const original = join(root, "original.mov");
  writeFileSync(original, "original");
  const legacy = join(root, project, "tmp-legacy");
  mkdirSync(legacy);
  writeFileSync(join(legacy, "clip-source.mov"), "keep this");
  const other = createScratch(db, root, project);
  try {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "tests/job-scratch-child.ts", "stage", root, project],
      { stdio: ["ignore", "ignore", "inherit", "ipc"] },
    );
    const exit = once(child, "exit");
    try {
      const path = await Promise.race([
        once(child, "message").then(([message]) => String(message)),
        exit.then(() => {
          throw Error("worker exited before staging");
        }),
      ]);
      reclaimScratch(db, root);
      expect(readFileSync(join(path, "partial.mov"), "utf8")).toBe("partial");
      symlinkSync(original, join(path, "external"));
      child.kill("SIGKILL");
      await exit;
      const restart = () =>
        promisify(execFile)(process.execPath, [
          "--import",
          "tsx",
          "tests/job-scratch-child.ts",
          "restore",
          root,
          project,
        ]);
      await Promise.all([restart(), restart()]);
      reclaimScratch(db, root);
      expect(existsSync(path)).toBe(false);
      expect(existsSync(other.path)).toBe(true);
      expect(readFileSync(original, "utf8")).toBe("original");
      expect(readFileSync(join(legacy, "clip-source.mov"), "utf8")).toBe(
        "keep this",
      );
    } finally {
      if (child.exitCode === null && child.signalCode === null)
        child.kill("SIGKILL");
      await exit;
    }
  } finally {
    other.release();
  }
  expect(existsSync(other.path)).toBe(false);
});

test("changing the registered directory to a symlink cannot authorize deletion", () => {
  const job = createScratch(db, root, project);
  const moved = join(dirname(job.path), basename(job.path) + "-moved");
  renameSync(job.path, moved);
  const unknown = join(root, "unknown");
  mkdirSync(unknown);
  writeFileSync(join(unknown, "keep"), "private");
  symlinkSync(unknown, job.path, "dir");
  job.release();
  reclaimScratch(db, root);
  expect(readFileSync(join(unknown, "keep"), "utf8")).toBe("private");
  expect(existsSync(job.path)).toBe(true);
  expect(existsSync(moved)).toBe(true);
});

test("registration failure leaves no media directory available for work", () => {
  db.exec("DROP TABLE job_scratch");
  expect(() => createScratch(db, root, project)).toThrow();
  expect(() => createScratch(db, root, "../escape")).toThrow();
  expect(readdirSync(join(root, project))).toEqual([]);
});

test("cleanup leaves unknown siblings and retries the empty container on a later startup", () => {
  const job = createScratch(db, root, project);
  const container = dirname(job.path);
  const unknown = join(container, "other");
  writeFileSync(unknown, "keep");
  job.release();
  expect(existsSync(job.path)).toBe(false);
  expect(readFileSync(unknown, "utf8")).toBe("keep");
  expect(db.prepare("SELECT id FROM job_scratch").all()).toHaveLength(1);
  rmSync(unknown);
  reclaimScratch(db, root);
  expect(existsSync(container)).toBe(false);
  expect(db.prepare("SELECT id FROM job_scratch").all()).toHaveLength(0);
});

test("a replacement work directory at the same path is kept", () => {
  const job = createScratch(db, root, project);
  const privateWork = join(dirname(job.path), "moved");
  renameSync(job.path, privateWork);
  mkdirSync(job.path);
  const unrelated = join(job.path, "private.mov");
  writeFileSync(unrelated, "keep");
  job.release();
  expect(readFileSync(unrelated, "utf8")).toBe("keep");
  expect(existsSync(privateWork)).toBe(true);
});
