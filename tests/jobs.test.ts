import { test, expect, vi, onTestFinished } from "vitest";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { assemble, compile } from "../src/server/editorial/bounds";
import type { Project } from "../src/schemas/commands";
test("una reserva recuperada rechaza al worker anterior y bloquea enlaces externos", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hs-resume-"));
  const source = join(dir, "source");
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", source);
  mkdirSync(join(source, "folder"), { recursive: true });
  writeFileSync(join(source, "audio.wav"), "fixture");
  const { claim, command, update, inside, sources } =
    await import("../src/server/jobs/db");
  const { folders, music } = sources();
  command({
    action: "create",
    commandId: "create",
    folderId: folders[0].id,
    musicId: music[0].id,
    name: "test",
    targetFrames: 90,
  });
  const first = claim()!;
  const clock = vi.spyOn(Date, "now").mockReturnValue(first.run.lease! + 10);
  try {
    const recovered = claim()!;
    expect(recovered.run.id).toBe(first.run.id);
    expect(recovered.run.attempt).not.toBe(first.run.attempt);
    expect(update(first, "succeeded")).toBe(false);
    expect(update(recovered)).toBe(true);
    const link = join(source, "folder", "linked.mp4");
    symlinkSync(join(source, "audio.wav"), link);
    expect(() => inside(join(source, "folder"), link)).toThrow();
  } finally {
    clock.mockRestore();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});

async function openProject() {
  const dir = mkdtempSync(join(tmpdir(), "hs-jobs-"));
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", join(dir, "source"));
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  mkdirSync(join(dir, "source", "folder"), { recursive: true });
  const db = await import("../src/server/jobs/db");
  const { folders, music } = db.sources();
  const create = (name: string) =>
    db.command({
      action: "create",
      commandId: name,
      folderId: folders[0].id,
      musicId: music[0].id,
      name,
      targetFrames: 90,
    });
  const { projectId } = create("first");
  const base = { projectId, expectedRevision: 1 };
  return { db, base, create, p: db.claim(projectId)! };
}

function seedAssembly(p: Project) {
  p.catalog = {
    version: 1,
    projectId: p.id,
    fps: 30,
    targetFrames: p.targetFrames,
    clips: [
      {
        clipId: "clip",
        sourceHash: "source",
        frames: 90,
        hasAudio: true,
        proxyId: "proxy",
        keyframeIds: ["1", "2", "3"],
        description: "Muestra",
        transcript: null,
        voice: null,
        laughter: null,
        emotionScore: null,
        visualQuality: null,
      },
    ],
  };
  p.edl = compile(assemble(p.catalog), p.catalog, p.revision);
  p.localAssembly = true;
}

test("una pestaña desactualizada no cancela ni reintenta el trabajo de otra", async () => {
  const { db, base, p } = await openProject();
  vi.resetModules();
  const other = await import("../src/server/jobs/db");
  const cancel = { ...base, commandId: "stop", action: "cancel" };
  expect(() => db.command(cancel)).toThrow();
  const first = { ...cancel, runId: p.run.id };
  const receipt = db.command(first);
  const retry = { ...base, action: "retry", commandId: "again" };
  expect(() => db.command(retry)).toThrow();
  const second = other.command({ ...retry, runId: p.run.id });
  const active = other.claim(p.id)!;
  expect(active.run.id).toBe(second.runId);
  expect(db.command(first)).toEqual(receipt);
  for (const action of ["cancel", "retry"])
    expect(() =>
      db.command({ ...first, commandId: "late-" + action, action }),
    ).toThrow(/trabajo cambió/);
  expect(db.update(p, "succeeded")).toBe(false);
  expect(other.update(active, "succeeded")).toBe(true);
  expect(() =>
    db.command({ ...retry, commandId: "repeat", runId: active.run.id }),
  ).toThrow(/fallido o cancelado/);
  expect(db.get(p.id).run.status).toBe("succeeded");
});

test("aceptar y descartar exigen la propuesta que vio cada cliente", async () => {
  const { db, base, p } = await openProject();
  vi.resetModules();
  const other = await import("../src/server/jobs/db");
  seedAssembly(p);
  db.update(p, "succeeded");
  const scene = { ...base, action: "scene", cutId: "0-0" };
  db.command({ ...scene, commandId: "a", instruction: "solo voz" });
  const a = db.get(p.id);
  other.command({ ...scene, commandId: "b", instruction: "sin audio" });
  const b = other.get(p.id);
  expect(a.proposal!.revision).toEqual(b.proposal!.revision);
  expect(a.proposalId).not.toEqual(b.proposalId);
  expect(a.proposal).not.toEqual(b.proposal);
  for (const action of ["accept", "discard"]) {
    const order = { ...base, action, commandId: action };
    expect(() => db.command(order)).toThrow();
    expect(() => db.command({ ...order, proposalId: a.proposalId })).toThrow(
      /propuesta cambió/,
    );
  }
  expect(db.get(p.id)).toEqual(b);
  other.command({ ...scene, commandId: "c", instruction: "sin audio" });
  const c = other.get(p.id);
  expect(c.proposal).toEqual(b.proposal);
  expect(c.proposalId).not.toEqual(b.proposalId);
  const accept = {
    ...base,
    action: "accept",
    commandId: "yes",
    proposalId: c.proposalId,
  };
  const receipt = db.command(accept);
  expect(db.command(accept)).toEqual(receipt);
  const saved = db.get(p.id);
  expect(saved.edl).toEqual(c.proposal);
  expect(saved.localAssembly).toBe(true);
  expect(saved.proposalId).toBeUndefined();
  expect(saved.proposalSource).toBeUndefined();
});

test("las propuestas anteriores a los identificadores siguen disponibles", async () => {
  const { db, base, p } = await openProject();
  seedAssembly(p);
  p.proposal = { ...p.edl!, revision: 2 };
  db.update(p, "succeeded");
  const proposalId = db.projects()[0].proposalId;
  expect(proposalId).toBeTruthy();
  db.restore();
  expect(db.get(p.id).proposalId).toBe(proposalId);
  db.command({ ...base, action: "discard", commandId: "drop", proposalId });
  expect(db.get(p.id).proposal).toBeUndefined();
  expect(db.get(p.id).edl).toEqual(p.edl);
});

test("al restaurar un proyecto incompleto siguen disponibles los demás trabajos", async () => {
  const { db, base, p, create } = await openProject();
  seedAssembly(p);
  p.qa = {
    version: 1,
    revision: 1,
    engine: "ffmpeg",
    adjusted: false,
    checks: [],
    final: null,
  };
  p.output = { id: "a.mp4", revision: 1, frames: 90 };
  mkdirSync(db.artifact(p, ""));
  const source = db.artifact(p, p.output.id);
  writeFileSync(source, "video");
  db.update(p, "succeeded");
  const saved = (name: string) => join(db.folder(p), name);
  const files = ["catalog.json", "edl.json", "qa-report.json"];
  for (const name of files) expect(existsSync(saved(name))).toBe(true);
  const second = create("second");
  rmSync(source);
  db.restore();
  expect(db.claim()!.id).toBe(second.projectId);
  const ingest = { ...base, action: "ingest", commandId: "rebuild" };
  expect(() => db.command(ingest)).toThrow(/carpeta/);
  expect(db.get(p.id).edl).toEqual(p.edl);
  writeFileSync(join(db.sourceDirectory(p), "A.mp4"), "fixture");
  db.command(ingest);
  db.restore();
  for (const name of files) expect(existsSync(saved(name))).toBe(false);
  expect(readFileSync(saved("output/final.mp4"), "utf8")).toBe("video");
  expect(db.claim()!.id).toBe(p.id);
});

test("los archivos de prueba parten de una biblioteca privada temporal", () => {
  for (const name of [
    "WORKSPACE_ROOT",
    "IMPORT_ROOT",
    "HEIRLOOM_BACKUP_ROOT",
  ]) {
    expect(process.env[name]).toMatch(
      /heirloom-test-library-[^/\\]+[/\\](workspace|imports|backups)$/,
    );
  }
});

test("abrir la misma biblioteca al iniciar conserva el contenido y el tiempo de espera", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { initializeJobs } = await import("../src/server/jobs/initialize");
  const dir = mkdtempSync(join(tmpdir(), "hs-start-"));
  const path = join(dir, "jobs.sqlite");
  const first = new DatabaseSync(path);
  const next = new DatabaseSync(path);
  onTestFinished(() => {
    next.close();
    first.close();
    rmSync(dir, { recursive: true, force: true });
  });
  // Simulate SQLITE_BUSY on lock upgrade deterministically. Both handles
  // still perform the full SQLite initialization on the same real file.
  const exec = next.exec.bind(next);
  let switches = 0;
  vi.spyOn(next, "exec").mockImplementation((sql) => {
    if (sql.includes("journal_mode") && ++switches === 1) {
      initializeJobs(first);
      first.exec("INSERT INTO projects(id,data) VALUES ('previous', '{}')");
      throw Object.assign(new Error("busy"), { errcode: 5 });
    }
    exec(sql);
  });
  initializeJobs(next);
  expect(switches).toBe(2);
  expect(next.prepare("PRAGMA journal_mode").get()).toMatchObject({
    journal_mode: "wal",
  });
  expect(next.prepare("PRAGMA busy_timeout").get()).toMatchObject({
    timeout: 5000,
  });
  expect(next.prepare("SELECT id FROM projects").all()).toEqual([
    { id: "previous" },
  ]);
  next.exec("INSERT INTO commands(id) VALUES ('new')");
  expect(first.prepare("SELECT id FROM commands").get()).toMatchObject({
    id: "new",
  });
});

test("no reintentar un fallo de disco durante la apertura", async () => {
  const { DatabaseSync } = await import("node:sqlite");
  const { initializeJobs } = await import("../src/server/jobs/initialize");
  const db = new DatabaseSync(":memory:");
  onTestFinished(() => db.close());
  const e = Object.assign(new Error("fallo de disco"), { errcode: 10 });
  const run = vi.spyOn(db, "exec").mockImplementation(() => {
    throw e;
  });
  expect(() => initializeJobs(db)).toThrow(e);
  expect(run).toHaveBeenCalledTimes(1);
});

test("a failed media job releases its registered scratch", async () => {
  const { db, p } = await openProject();
  const { DatabaseSync } = await import("node:sqlite");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const audit = new DatabaseSync(join(db.root, "jobs.sqlite"));
  try {
    audit.exec(`
      CREATE TABLE scratch_trace (directory TEXT);
      CREATE TRIGGER trace_scratch AFTER INSERT ON job_scratch BEGIN
        INSERT INTO scratch_trace VALUES (NEW.directory);
      END;
    `);
    p.musicId = "missing-test-track";
    await processJob(p);
    expect(db.get(p.id).run.status).toBe("failed");
    const traces = audit.prepare("SELECT directory FROM scratch_trace").all();
    expect(traces).toHaveLength(1);
    expect(existsSync(String(traces[0].directory))).toBe(false);
    expect(audit.prepare("SELECT id FROM job_scratch").all()).toHaveLength(0);
  } finally {
    audit.close();
  }
});
