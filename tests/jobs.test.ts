import { test, expect, vi, onTestFinished } from "vitest";
import { clean } from "../src/arrange";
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
import { assemble, compile, hash } from "../src/server/editorial/bounds";
import { canReopenStories } from "../src/assembly";
import type { Project, StoryOption } from "../src/schemas/commands";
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

async function chooseFirstStory(single = false) {
  const { db, base, p } = await openProject();
  seedAssembly(p);
  p.localAssembly = undefined;
  p.discover = true;
  p.protectVoices = true;
  p.edl = undefined;
  p.grid = {
    musicHash: "track.wav",
    method: "manual",
    confidence: null,
    beats: [30, 60],
    onsets: [],
  };
  const clip = { ...p.catalog!.clips[0], frames: 900 };
  p.catalog = { ...p.catalog!, clips: [clip] };
  const options: StoryOption[] = (single ? [0] : [0, 300, 600]).map((start) => {
    const acts = [0, 30, 60].map((offset) => [
      {
        clipId: clip.clipId,
        inFrame: start + offset,
        outFrame: start + offset + 30,
        keepOriginalAudio: start > 0,
      },
    ]);
    const edl = {
      ...compile({ acts }, p.catalog!, 1),
      beatsHash: hash(p.grid),
    };
    return {
      id: hash([edl.catalogHash, edl.beatsHash, edl.acts]),
      kind: start ? "voice" : "sequence",
      title: "Historia " + start,
      detail: "Prueba local",
      edl,
      ...(start && {
        voiceExcerpt: {
          clipId: clip.clipId,
          clipSnapshot: hash(clip),
          inFrame: start + 30,
          outFrame: start + 60,
        },
      }),
    };
  });
  p.stories = options;
  expect(db.update(p, "succeeded")).toBe(true);
  const choose = {
    ...base,
    action: "chooseStory",
    commandId: "choose",
    runId: p.run.id,
    storyId: options[0].id,
  };
  const { runId } = db.command(choose);
  const reopen = {
    ...base,
    action: "reopenStories",
    runId,
    commandId: "reopen",
  };
  return { db, base, p, options, choose, reopen };
}

test.each(["cancelled", "failed"] as const)(
  "recupera las ofertas exactas tras la primera exportación %s",
  async (status) => {
    const { db, base, p, options, choose, reopen } = await chooseFirstStory();
    const worker = db.claim(p.id)!;
    expect(() => db.command(reopen)).toThrow();
    if (status === "failed") {
      worker.qa = {
        version: 1,
        revision: 1,
        engine: "ffmpeg",
        adjusted: false,
        checks: [],
        final: null,
      };
      expect(db.update(worker, "failed")).toBe(true);
    } else db.command({ ...reopen, commandId: "stop", action: "cancel" });
    expect(canReopenStories(db.get(p.id))).toBe(true);
    rmSync(join(db.imports, "folder"), { recursive: true });
    const { invoke } = await import("../src/server/agent/headless");
    const permissions = {
      write: false,
      allowExternal: false,
      labels: false,
      transcripts: false,
    };
    expect(
      await invoke("project", { projectId: p.id }, permissions),
    ).toMatchObject({
      canReopenStories: true,
      runId: reopen.runId,
    });
    const args = { command: reopen };
    expect(await invoke("command", args, permissions)).toMatchObject({
      error: { code: "read_only" },
    });
    expect(
      await invoke("command", args, { ...permissions, proposeOnly: true }),
    ).toMatchObject({ error: { code: "proposal_only" } });
    expect(
      await invoke("command", args, { ...permissions, write: true }),
    ).toMatchObject({ ok: true });
    const receipt = db.command(reopen);
    expect(receipt.revision).toBe(2);
    expect(receipt.runId).not.toBe(reopen.runId);
    expect(db.update(worker, "succeeded")).toBe(false);
    const picker = db.get(p.id);
    expect(picker.stories).toEqual(
      options.map((s) => ({ ...s, edl: { ...s.edl, revision: 2 } })),
    );
    expect(picker.catalog).toEqual(p.catalog);
    expect(picker.grid).toEqual(p.grid);
    expect(picker.run.status).toBe("succeeded");
    expect(picker.edl).toBeUndefined();
    expect(picker.qa).toBeUndefined();
    expect(picker.firstStoryExport).toBeUndefined();
    expect(db.claim(p.id)).toBeUndefined();
    expect(() =>
      db.command({
        ...base,
        action: "save",
        commandId: "old-save",
        draft: { acts: clean(worker.edl!) },
      }),
    ).toThrow(/edición cambió/);
    expect(() =>
      db.command({ ...choose, commandId: "old-choice", expectedRevision: 2 }),
    ).toThrow(/selección cambió/);
    expect(() =>
      db.command({
        ...reopen,
        action: "retry",
        commandId: "old-retry",
        expectedRevision: 2,
      }),
    ).toThrow(/trabajo cambió/);
    db.command({
      ...choose,
      commandId: "next",
      expectedRevision: 2,
      runId: receipt.runId,
      storyId: options[2].id,
    });
    const next = db.get(p.id);
    expect(next.edl).toEqual(picker.stories![2].edl);
    expect(next.run.status).toBe("queued");
    expect(db.command(reopen)).toEqual(receipt);
    expect(db.get(p.id)).toEqual(next);
  },
);

test("el reintento mantiene el montaje y gana frente a una ventana atrasada", async () => {
  const { db, p, reopen } = await chooseFirstStory();
  const worker = db.claim(p.id)!;
  db.update(worker, "failed");
  const second = db.command({ ...reopen, action: "retry", commandId: "retry" });
  expect(() => db.command(reopen)).toThrow(/trabajo cambió/);
  const again = db.claim(p.id)!;
  expect(again.edl).toEqual(worker.edl);
  db.update(again, "failed");
  expect(() => db.command({ ...reopen, runId: second.runId })).toThrow(
    /volver a elegir/,
  );
});

test("la elección no sustituye una propuesta, una edición o una exportación previa", async () => {
  const { db, p, base, reopen } = await chooseFirstStory();
  const worker = db.claim(p.id)!;
  db.update(worker, "failed");
  const stopped = db.get(p.id);
  for (const state of [
    { firstStoryExport: undefined },
    { output: { id: "film", revision: 1, frames: 90 } },
    { history: [{ id: "older", revision: 1, frames: 90 }] },
    { run: { ...stopped.run, operation: "render" } },
  ])
    expect(canReopenStories({ ...stopped, ...state })).toBe(false);
  db.command({
    ...base,
    action: "scene",
    commandId: "offer",
    cutId: "0-0",
    instruction: "sin audio",
  });
  const proposed = db.get(p.id);
  expect(proposed.proposal).toBeDefined();
  expect(() => db.command(reopen)).toThrow(/volver a elegir/);
  expect(db.get(p.id)).toEqual(proposed);
  db.command({
    ...base,
    action: "accept",
    commandId: "accept",
    proposalId: proposed.proposalId,
  });
  expect(() => db.command(reopen)).toThrow(/edición cambió/);
  expect(db.get(p.id).edl).toEqual(proposed.proposal);
});

test.each(["edl", "catalog", "grid"] as const)(
  "rechaza la recuperación si el contenido de %s ya cambió",
  async (field) => {
    const { db, p, reopen } = await chooseFirstStory();
    const worker = db.claim(p.id)!;
    if (field === "edl")
      worker.edl = {
        ...worker.edl!,
        acts: worker.firstStoryExport!.options[2].edl.acts,
      };
    if (field === "catalog")
      worker.catalog = {
        ...worker.catalog!,
        clips: [{ ...worker.catalog!.clips[0], description: "Otra" }],
      };
    if (field === "grid") worker.grid = { ...worker.grid!, beats: [15] };
    db.update(worker, "failed");
    const stopped = db.get(p.id);
    expect(canReopenStories(stopped)).toBe(false);
    expect(() => db.command(reopen)).toThrow(/volver a elegir/);
    expect(db.get(p.id)).toEqual(stopped);
  },
);

test("una sola historia conserva la opción de reintentar", async () => {
  const { db, p, reopen } = await chooseFirstStory(true);
  db.command({ ...reopen, action: "cancel", commandId: "cancel" });
  expect(() => db.command(reopen)).toThrow(/volver a elegir/);
  expect(db.get(p.id).edl).toBeDefined();
});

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

test("another montage recovers a lease and validates the soundtrack before offering the edit", async () => {
  const { db, p, base } = await openProject();
  seedAssembly(p);
  const first = p.catalog!.clips[0];
  p.catalog = {
    ...p.catalog!,
    clips: [
      first,
      {
        ...first,
        clipId: "photo",
        sourceHash: "photo",
        photo: true,
        hasAudio: false,
      },
    ],
  };
  p.edl = compile(assemble(p.catalog), p.catalog, p.revision);
  p.output = { id: "saved.mp4", frames: 90, revision: 1 };
  p.mode = "fixture";
  p.localAssembly = undefined;
  p.musicId = "local-track";
  p.musicFrames = 60;
  db.update(p, "succeeded");
  const direct = { ...base, commandId: "other", action: "direct" };
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const receipt = db.command(direct);
  await processJob(db.claim(p.id)!);
  const failed = db.get(p.id);
  expect(failed.run.status).toBe("failed");
  expect(failed.run.error).toMatch(/duración de la pista/);
  expect(failed.output).toEqual(p.output);
  expect(failed.otherCuts).toBeUndefined();
  db.command({
    ...base,
    action: "retry",
    commandId: "retry",
    runId: receipt.runId,
  });
  const abandoned = db.claim(p.id)!;
  const clock = vi.spyOn(Date, "now").mockReturnValue(abandoned.run.lease! + 1);
  try {
    const recovered = db.claim(p.id)!;
    await processJob(abandoned);
    recovered.musicFrames = p.edl.durationFrames;
    await processJob(recovered);
    const review = db.get(p.id);
    expect(review.run.status, review.run.error).toBe("succeeded");
    expect(review.proposal?.durationFrames).toBe(90);
    expect(review.otherCuts?.seen).toHaveLength(2);
    expect(review.output).toEqual(p.output);
    expect(review.edl).toEqual(p.edl);
    expect(db.command(direct)).toEqual(receipt);
    expect(() => db.command({ ...direct, commandId: "replace" })).toThrow(
      /propuesta pendiente/,
    );
    expect(db.get(p.id).proposalId).toBe(review.proposalId);
  } finally {
    clock.mockRestore();
  }
});

test("a single continuous voice across acts gets an explanation and keeps its entire mix", async () => {
  const { db, p, base } = await openProject();
  seedAssembly(p);
  p.edl = compile(
    {
      acts: p.edl!.acts.map((act) =>
        act.map((c) => ({ ...c, keepOriginalAudio: true, muteMusic: true })),
      ),
    },
    p.catalog!,
    p.revision,
  );
  db.update(p, "succeeded");
  db.command({ ...base, action: "direct", commandId: "voice" });
  const { processJob } = await import("../src/server/effect/pipeline/run");
  await processJob(db.claim(p.id)!);
  const result = db.get(p.id);
  expect(result.run).toMatchObject({
    status: "succeeded",
    otherCutNotice: "continuous",
  });
  expect(result.edl).toEqual(p.edl);
  expect(result.proposalId).toBeUndefined();
  expect(result.proposal).toBeUndefined();
});

test("another opening leaves the early exchange, music, overlays and last image in place", async () => {
  const { p } = await openProject();
  seedAssembly(p);
  const { nextLocalCut } = await import("../src/server/editorial/other-cut");
  const { selectionChange, reviewVersion } =
    await import("../src/proposal-review");
  const first = p.catalog!.clips[0];
  const photo = (clipId: string) => ({
    ...first,
    clipId,
    photo: true,
    sourceHash: clipId,
    hasAudio: false,
    frames: 120,
  });
  const talk = {
    ...first,
    voice: [{ inFrame: 18, outFrame: 106 }],
    frames: 240,
  };
  const group = (clipId: string, outFrame = 90) => ({
    clipId,
    inFrame: 0,
    outFrame,
    keepOriginalAudio: false,
  });
  const line = {
    ...group("clip", 60),
    keepOriginalAudio: true,
    originalReduction: 6 as const,
    muteMusic: true,
  };
  const catalog: NonNullable<Project["catalog"]> = {
    ...p.catalog!,
    clips: [
      photo("door"),
      talk,
      photo("near"),
      photo("field"),
      photo("late"),
      photo("stars"),
      photo("child"),
    ],
  };
  p.catalog = catalog;
  // A reply continues into the next act. A cutaway and a late resolution
  // are intentional, even on a disconnected automatic project.
  p.edl = compile(
    {
      acts: [
        [group("door", 102), line],
        [
          { ...line, inFrame: 60, outFrame: 125 },
          { ...group("near"), muteMusic: true },
          group("field", 74),
        ],
        [
          { ...line, inFrame: 125, outFrame: 240, cutawayPhotoId: "child" },
          group("late", 80),
          group("stars"),
        ],
      ],
    },
    catalog,
    1,
  );
  const saved = p.edl.acts.flat();
  const next = nextLocalCut(p)!;
  const revised = next.acts.flat();
  expect(revised.map((c) => c.clipId)).toEqual([
    "field",
    "clip",
    "clip",
    "near",
    "door",
    "clip",
    "late",
    "stars",
  ]);
  expect(revised.map((c, i) => ({ ...c, clipId: saved[i].clipId }))).toEqual(
    saved,
  );
  expect(
    selectionChange(
      reviewVersion(clean(p.edl), catalog),
      reviewVersion(clean(next), catalog),
    ),
  ).toMatch(/primera foto.*5.*grabaciones.*final/i);
  const second = nextLocalCut(p)!;
  expect(second.acts.flat()[0].clipId).toBe("late");
  expect(second.acts.flat().at(-1)).toEqual(saved.at(-1));

  // Ambient sound leads into the first sentence, across a technical split.
  const later: typeof catalog = {
    ...catalog,
    clips: [
      catalog.clips[0],
      { ...talk, voice: [{ inFrame: 78, outFrame: 118 }] },
      ...catalog.clips.slice(2),
    ],
  };
  const replay = (cat = later, acts = clean(p.edl!)) => ({
    ...p,
    catalog: cat,
    edl: compile({ acts }, cat, 1),
    otherCuts: undefined,
  });
  const lead = replay();
  expect(
    nextLocalCut(lead)!
      .acts.flat()
      .map((c) => c.clipId),
  ).toEqual(revised.map((c) => c.clipId));
  const { applyPlan } = await import("../src/server/agent/apply");
  const { localPlan } = await import("../src/server/agent/local");
  const plan = localPlan(
    "Dame una interpretación completamente diferente.",
    1,
    saved.length,
  );
  const chat = applyPlan(replay(), plan);
  expect(chat.candidate?.acts).toEqual(clean(next));
  expect(chat.changes.join(" ")).toMatch(/primera foto/);
  const { keepShot } = await import("../src/kept-moment");
  const marked = replay();
  marked.edl = { ...marked.edl, keptMoment: keepShot(saved[4], later, saved) };
  expect(nextLocalCut(marked)!.acts.flat()[0].clipId).toBe("late");
  const shorter: typeof catalog = {
    ...later,
    clips: [
      later.clips[0],
      ...later.clips
        .slice(1)
        .map((c) => (c.clipId === "field" ? { ...c, frames: 83 } : c)),
    ],
  };
  expect(nextLocalCut(replay(shorter))!.acts.flat()[0].clipId).toBe("late");
  const layered = clean(p.edl);
  layered[2][0] = { ...layered[2][0], cutawayPhotoId: "field" };
  expect(nextLocalCut(replay(later, layered))!.acts.flat()[0].clipId).toBe(
    "late",
  );
  const without: typeof catalog = {
    ...later,
    clips: [
      later.clips[0],
      ...later.clips.slice(1).map((c) => ({ ...c, voice: null })),
    ],
  };
  expect(nextLocalCut(replay(without))!.acts.flat().at(-1)?.clipId).not.toBe(
    "stars",
  );
});

test("the director finds another opening without joining a deliberately interrupted exchange", async () => {
  const { p } = await openProject();
  seedAssembly(p);
  const first = {
    ...p.catalog!.clips[0],
    frames: 240,
    reservedVoice: [{ inFrame: 45, outFrame: 75 }],
  };
  const still = (clipId: string) => ({
    ...first,
    clipId,
    sourceHash: clipId,
    photo: true,
    hasAudio: false,
    reservedVoice: undefined,
  });
  p.catalog = {
    ...p.catalog!,
    clips: [first, still("bridge"), still("hill"), still("beach")],
  };
  const speech = (inFrame: number) => ({
    inFrame,
    outFrame: inFrame + 60,
    clipId: "clip",
    keepOriginalAudio: true,
  });
  const photo = (clipId: string) => ({
    clipId,
    inFrame: 0,
    outFrame: 60,
    keepOriginalAudio: false,
  });
  p.edl = compile(
    {
      acts: [
        [speech(0), photo("bridge")],
        [speech(60), photo("hill")],
        [photo("beach"), speech(180)],
      ],
    },
    p.catalog,
    1,
  );
  const { nextLocalCut } = await import("../src/server/editorial/other-cut");
  const original = clean(p.edl);
  const result = nextLocalCut(p);
  expect(result?.acts.flat().map((c) => c.clipId)).toEqual([
    "hill",
    "clip",
    "bridge",
    "clip",
    "clip",
    "beach",
  ]);
  expect(clean(p.edl)).toEqual(original);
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

test("la biblioteca sigue visible cuando desaparece la raíz de importación", async () => {
  const { db, p } = await openProject();
  const { invoke } = await import("../src/server/agent/headless");
  const permissions = {
    write: false,
    transcripts: false,
    labels: false,
    allowExternal: false,
  };
  const { renameSync } = await import("node:fs");
  renameSync(db.imports, db.imports + ".offline");
  expect(() => db.sources()).toThrow();
  expect(db.listAvailableSources()).toMatchObject({
    importsUnavailable: true,
    folders: [],
  });
  expect(await invoke("sources", {}, permissions)).toMatchObject({
    ok: true,
    importsUnavailable: true,
    folders: [],
  });
  expect(db.projects().some((project) => project.id === p.id)).toBe(true);
  expect(existsSync(db.imports)).toBe(false);
  renameSync(db.imports + ".offline", db.imports);
  expect(db.listAvailableSources().folders).toHaveLength(1);
  expect(await invoke("sources", {}, permissions)).not.toHaveProperty(
    "importsUnavailable",
    true,
  );
});
for (const mode of ["manual", "automatic"] as const)
  test(
    "una historia sin opciones en " +
      mode +
      " se rechaza sin pedir acceso externo",
    async () => {
      const { db, p } = await openProject();
      p.mode = mode;
      db.update(p, "failed");
      const { invoke } = await import("../src/server/agent/headless");
      const req = {
        action: "reopenStories",
        projectId: p.id,
        commandId: "volverSinOtra",
        expectedRevision: p.revision,
        runId: p.run.id,
      };
      const res = await invoke(
        "command",
        { command: req },
        {
          write: true,
          allowExternal: false,
          labels: false,
          transcripts: false,
        },
      );
      expect(res).toMatchObject({
        ok: false,
        error: { code: "stories_unavailable" },
        recovery: { effect: "unchanged", next: { kind: "read_project" } },
      });
      expect(db.get(p.id).run.id).toBe(p.run.id);
    },
  );
