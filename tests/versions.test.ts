import { captionProject } from "./caption-project";
import { exportStatus } from "../src/export-state";
import { test, expect, vi, onTestFinished } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  writeFileSync,
  readFileSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { assemble, compile, hash } from "../src/server/editorial/bounds";
import type { Project } from "../src/schemas/commands";
import { clean } from "../src/arrange";

const previousFinish = {
  title: "Título privado",
  credit: "Crédito privado",
  color: "silver",
  dissolve: true,
  duckDb: 7,
} as const;
const currentFinish = {
  largeCards: true,
  title: "Nuevo",
  credit: "Texto",
  color: "sun",
  dissolve: false,
  sourceReduction: 12,
} as const;
async function setup(finish?: Project["finish"]) {
  const dir = mkdtempSync(join(tmpdir(), "hs-history-"));
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", join(dir, "inputs"));
  mkdirSync(join(dir, "inputs", "folder"), { recursive: true });
  const db = await import("../src/server/jobs/db");
  const sql = new DatabaseSync(join(dir, "work", "jobs.sqlite"));
  onTestFinished(() => {
    sql.close();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  });
  function publish(p: Project) {
    const frames = p.edl!.durationFrames;
    const id = hash(["export", p.revision]) + ".mp4";
    mkdirSync(db.artifact(p, ""), { recursive: true });
    writeFileSync(db.artifact(p, id), "synthetic " + p.revision);
    if (p.output) p.history = [p.output, ...(p.history ?? [])].slice(0, 5);
    p.output = {
      id,
      frames,
      revision: p.revision,
      receipt: {
        effective: "ffmpeg",
        requested: "ffmpeg",
        version: "test",
        elapsed: 1,
        mixId: hash([p.grid!.musicHash, p.edl!.acts]),
        final: {
          passed: true,
          sha256: hash(["synthetic", p.revision]),
          frames,
          width: 1920,
          height: 1080,
          fps: 30,
          codec: "h264",
          hasAudio: true,
          decoded: true,
          lufs: -14,
          peakDbtp: -2,
        },
      },
    };
    expect(db.update(p, "succeeded")).toBe(true);
  }
  const { projectId } = db.command({
    action: "create",
    commandId: "create",
    name: "Nombre privado",
    folderId: db.sources().folders[0].id,
    musicId: "walzer-tender",
    targetFrames: 90,
    finish,
  });
  const first = db.claim(projectId)!;
  first.catalog = {
    version: 1,
    projectId,
    fps: 30,
    targetFrames: 90,
    clips: [
      {
        clipId: "clip",
        frames: 120,
        hasAudio: true,
        sourceHash: "source",
        proxyId: "proxy",
        keyframeIds: ["a", "b", "c"],
        description: "Descripción privada",
        transcript: null,
        voice: null,
        laughter: null,
        emotionScore: null,
        visualQuality: null,
      },
    ],
  };
  first.edl = compile(assemble(first.catalog), first.catalog, 1, false);
  first.grid = {
    musicHash: "old",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  first.musicFrames = 90;
  first.mode = "automatic";
  first.usage = [
    { stage: "director", model: "mock", input: 1, output: 1, cost: 0 },
  ];
  publish(first);
  db.command({
    action: "edit",
    projectId,
    commandId: "edit",
    expectedRevision: 1,
    cutId: "0-0",
    change: { op: "shorten", frames: 10 },
  });
  const current = db.claim(projectId)!;
  current.finish = currentFinish;
  current.musicId = "walzer-play";
  current.grid = {
    musicHash: "new",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  current.musicFrames = 80;
  const base = { projectId, expectedRevision: 2 };
  const restore = {
    ...base,
    action: "restoreVersion",
    revision: 1,
    commandId: "restore",
  };
  return {
    first,
    current,
    publish,
    db,
    sql,
    base,
    restore,
    read: () => db.get(projectId),
  };
}

test.each([
  previousFinish,
  { ...previousFinish, quietReturn: true },
  { ...previousFinish, musicBridge: true },
  undefined,
])(
  "volver crea una propuesta exacta con la pista actual y acabado %o",
  async (finish) => {
    const { first, current, publish, db, base, restore, read } =
      await setup(finish);
    expect(() => db.command(restore)).toThrow(/trabajo en curso/);
    publish(current);
    const start = read();
    expect(db.editVersions(first.id, 2)).toEqual([
      {
        revision: 1,
        frames: 90,
        cuts: 3,
        color: finish?.color ?? "natural",
        hasTitles: !!finish,
        differentMusic: true,
      },
    ]);
    const receipt = db.command(restore);
    const proposal = read();
    expect(db.command(restore)).toEqual(receipt);
    expect(receipt).toMatchObject({ revision: 2, runId: start.run.id });
    expect(proposal.proposalId).toBeTruthy();
    expect(proposal.proposalSource).toBe("history");
    expect(proposal.proposalFromRevision).toBe(1);
    expect(proposal.proposalFinish).toEqual(finish);
    expect(proposal.proposal).toEqual({
      ...first.edl,
      revision: 3,
      beatsHash: hash(start.grid),
    });
    expect(proposal.edl).toEqual(start.edl);
    expect(proposal.run).toEqual(start.run);
    expect(proposal.finish).toEqual(currentFinish);
    expect(proposal.output).toEqual(start.output);
    expect(proposal.history).toEqual(start.history);
    expect(db.claim(first.id)).toBeUndefined();
    expect(() => db.command({ ...restore, commandId: "again" })).toThrow(
      /propuesta pendiente/,
    );
    expect(() =>
      db.command({
        ...base,
        action: "accept",
        proposalId: "wrong",
        commandId: "bad",
      }),
    ).toThrow(/propuesta cambió/);
    db.command({
      ...base,
      action: "accept",
      proposalId: proposal.proposalId,
      commandId: "yes",
    });
    const accepted = read();
    expect(accepted.edl).toEqual(proposal.proposal);
    expect(accepted.run).toMatchObject({
      status: "queued",
      operation: "restoreVersion",
    });
    expect(accepted.revision).toBe(3);
    expect(accepted.finish).toEqual(finish);
    expect(accepted.musicId).toBe(current.musicId);
    expect(accepted.grid).toEqual(current.grid);
    expect(accepted.history).toEqual(start.history);
    expect(accepted.output).toEqual(start.output);
    expect(accepted.usage).toEqual(start.usage);
    expect(accepted.proposalFinish).toBeUndefined();
    expect(accepted.proposalFromRevision).toBeUndefined();
    expect(readFileSync(db.artifact(first, first.output!.id), "utf8")).toBe(
      "synthetic 1",
    );
  },
);

test("descartar conserva la edición e impide aceptar una exportación perdida", async () => {
  const { first, current, publish, db, sql, base, restore, read } =
    await setup(previousFinish);
  publish(current);
  const revisions = sql.prepare("SELECT rev,data FROM revisions ORDER BY rev");
  const before = revisions.all();
  db.command(restore);
  expect(revisions.all()).toEqual(before);
  db.command({
    ...base,
    action: "discard",
    proposalId: read().proposalId,
    commandId: "discard",
  });
  expect(read().proposalFinish).toBeUndefined();
  expect(read().edl).toEqual(current.edl);
  expect(read().finish).toEqual(currentFinish);
  expect(revisions.all()).toEqual(before);
  db.command({ ...restore, commandId: "again" });
  rmSync(db.artifact(first, first.output!.id));
  expect(db.editVersions(first.id, 2)).toEqual([]);
  expect(() =>
    db.command({
      ...base,
      action: "accept",
      proposalId: read().proposalId,
      commandId: "yes",
    }),
  ).toThrow(/compatible/);
  expect(read().revision).toBe(2);
  expect(db.claim()).toBeUndefined();
});

test("no permite recuperar si la pista actual es demasiado corta", async () => {
  const { first, current, publish, db, restore } = await setup();
  current.musicId = "pista-propia";
  publish(current);
  expect(db.editVersions(first.id, 2)).toEqual([]);
  expect(() => db.command(restore)).toThrow(/pista/);
});

test("rechaza revisiones obsoletas, ajenas, con catálogo distinto, o sin exportación coincidente", async () => {
  const { first, current, publish, db, sql, restore, read } = await setup();
  publish(current);
  expect(() => db.editVersions(first.id, 1)).toThrow(/edición cambió/);
  expect(() => db.command({ ...restore, expectedRevision: 1 })).toThrow(
    /edición cambió/,
  );
  for (const revision of [0, 2, 3, 1.5])
    expect(() => db.command({ ...restore, revision })).toThrow();
  const rewrite = sql.prepare(
    "UPDATE revisions SET data=? WHERE project=? AND rev=1",
  );
  const original = first.edl!;
  const variants = [
    { ...first, id: "other" },
    { ...first, revision: 2 },
    { ...first, edl: { ...original, revision: 2 } },
    { ...first, edl: { ...original, catalogHash: "old" } },
    { ...first, catalog: { ...first.catalog, projectId: "another" } },
    { ...first, finish: { ...currentFinish, color: "bad" } },
    { ...first, output: { ...first.output, revision: 2 } },
    { ...first, output: { ...first.output, frames: 1 } },
    {
      ...first,
      output: {
        ...first.output,
        receipt: { ...first.output!.receipt, mixId: "other" },
      },
    },
    {
      ...first,
      output: {
        ...first.output,
        receipt: { ...first.output!.receipt, renderKey: "other" },
      },
    },
    { ...first, output: undefined },
    { ...first, edl: { ...original, acts: [[], [], []] } },
  ];
  for (const data of variants) {
    rewrite.run(JSON.stringify(data), first.id);
    expect(db.editVersions(first.id, 2)).toEqual([]);
    expect(() => db.command(restore)).toThrow(/compatible/);
  }
  rewrite.run(JSON.stringify(first), first.id);
  expect(db.editVersions(first.id, 2)).toHaveLength(1);
  expect(read().proposal).toBeUndefined();
});

test.each([
  previousFinish,
  { ...previousFinish, quietReturn: true },
  { ...previousFinish, musicBridge: true },
  undefined,
])(
  "el acabado opcional de una propuesta del agente solo se aplica al aceptar (%o)",
  async (finish) => {
    const { current, publish, db, base, read } = await setup();
    current.proposalSource = "agent";
    current.proposalId = "agent";
    current.proposal = { ...current.edl!, revision: 3 };
    current.proposalFinish = finish;
    publish(current);
    expect(read().finish).toEqual(currentFinish);
    db.command({
      ...base,
      action: "accept",
      proposalId: "agent",
      commandId: "agent-accept",
    });
    expect(read().finish).toEqual(finish ?? currentFinish);
    expect(read().proposalFinish).toBeUndefined();
  },
);

test("el historial devuelve como máximo las últimas 20 revisiones compatibles", async () => {
  const { first, current, publish, db } = await setup();
  publish(current);
  for (let revision = 3; revision <= 22; revision++) {
    db.command({
      projectId: first.id,
      action: "music",
      musicId: "walzer-play",
      expectedRevision: revision - 1,
      commandId: "m" + revision,
    });
    const p = db.claim()!;
    p.grid = current.grid;
    publish(p);
  }
  const versions = db.editVersions(first.id, 22);
  expect(versions.map((v) => v.revision)).toEqual(
    Array.from({ length: 20 }, (_, i) => 21 - i),
  );
  expect(JSON.stringify(versions)).not.toMatch(
    /privad|clipId|\.mp4|proxy|sourceHash|musici[dD]/,
  );
});

test("only an owner save may replace or release protection, and approval checks it again", async () => {
  const { current, publish, db, base, restore, read, sql } = await setup();
  publish(current);
  const { invoke } = await import("../src/server/agent/headless");
  const readOnly = {
    write: false,
    allowExternal: false,
    labels: false,
    transcripts: false,
  };
  const acts = clean(current.edl!);
  const draft = { acts };
  const expectedCatalogHash = current.edl!.catalogHash;
  const save = {
    ...base,
    action: "save",
    commandId: "protect",
    draft,
    keepShot: 2,
    expectedCatalogHash,
  };
  for (const invalid of [
    { ...save, keepShot: 0 },
    { ...save, keepShot: 4 },
    { ...save, expectedCatalogHash: "stale" },
    { ...save, expectedCatalogHash: undefined },
  ])
    expect(() => db.command(invalid)).toThrow();
  const receipt = db.command(save);
  expect(db.command(save)).toEqual(receipt);
  expect(() => db.command({ ...save, keepShot: 1 })).toThrow(/orden/);
  expect(() =>
    db.command({ ...save, commandId: "stale", keepShot: null }),
  ).toThrow(/edición cambió/);
  publish(db.claim(current.id)!);
  const marked = read();
  const kept = marked.edl!.keptMoment;
  expect(kept).toEqual({ ...acts[1][0], sourceHash: "source", scoreEdges: {} });
  const info = await invoke("project", { projectId: current.id }, readOnly);
  expect(info).toMatchObject({
    ok: true,
    keptMoment: { ...acts[1][0], shot: 2, movieInFrame: 20 },
  });
  expect(JSON.stringify(info)).not.toContain("sourceHash");
  const proposeOnly = { ...readOnly, proposeOnly: true };
  const order = {
    ...base,
    expectedRevision: 3,
    commandId: "propose",
    action: "propose",
    expectedCatalogHash,
    draft,
  };
  const propose = (command: unknown) =>
    invoke("command", { command }, proposeOnly);
  expect(await propose({ ...order, keepShot: null })).toMatchObject({
    ok: false,
    error: { code: "proposal_only" },
  });
  const conflict = { acts: structuredClone(acts) };
  conflict.acts[1][0] = { ...acts[1][0], keepOriginalAudio: true };
  expect(await propose({ ...order, draft: conflict })).toMatchObject({
    ok: false,
    error: { code: "kept_moment" },
  });
  expect(() =>
    db.command({
      ...base,
      action: "save",
      expectedRevision: 3,
      draft: conflict,
      commandId: "change",
    }),
  ).toThrow();
  expect(() =>
    db.saveReviewedEdit(marked, () => {}, conflict, currentFinish),
  ).toThrow();
  expect(() =>
    db.command({
      ...base,
      expectedRevision: 3,
      commandId: "restart",
      action: "ingest",
    }),
  ).toThrow();
  expect(read()).toEqual(marked);
  expect(await propose(order)).toMatchObject({ ok: true });
  const pending = read();
  expect(pending.proposal?.keptMoment).toEqual(kept);
  for (const change of [
    { action: "scene", instruction: "con audio", cutId: "1-0" },
    { action: "edit", change: { op: "shorten", frames: 1 }, cutId: "1-0" },
  ])
    expect(() =>
      db.command({
        ...base,
        ...change,
        expectedRevision: 3,
        commandId: "change",
      }),
    ).toThrow();
  expect(read()).toEqual(pending);
  const accept = {
    ...base,
    action: "accept",
    proposalId: pending.proposalId,
    expectedRevision: 3,
    commandId: "accept-moment",
  };
  // Simulate a pre-feature or stale pending candidate that discarded the mark.
  const inject = sql.prepare("UPDATE projects SET data=? WHERE id=?");
  inject.run(
    JSON.stringify({
      ...pending,
      proposal: compile(conflict, marked.catalog!, 4),
    }),
    current.id,
  );
  expect(() => db.command(accept)).toThrow();
  expect(read().output).toEqual(marked.output);
  expect(db.claim()).toBeUndefined();
  inject.run(JSON.stringify(pending), current.id);
  db.command(accept);
  expect(read().edl?.keptMoment).toEqual(kept);
  publish(db.claim(current.id)!);
  db.command({ ...restore, expectedRevision: 4 });
  expect(read().proposal?.keptMoment).toEqual(kept);
  db.command({
    ...base,
    action: "discard",
    expectedRevision: 4,
    commandId: "discard",
    proposalId: read().proposalId,
  });
  db.command({
    ...save,
    keepShot: 1,
    expectedRevision: 4,
    commandId: "replace",
    draft: {
      acts: conflict.acts.map((a, i) =>
        i ? acts[i] : [{ ...a[0], keepOriginalAudio: true }],
      ),
    },
  });
  publish(db.claim(current.id)!);
  expect(read().edl?.keptMoment).toMatchObject({
    inFrame: 0,
    keepOriginalAudio: true,
  });
  expect(
    db.editVersions(current.id, 5).find((v) => v.revision === 1),
  ).toMatchObject({ protectedConflict: true });
  expect(
    await invoke("project", { projectId: current.id }, readOnly),
  ).toMatchObject({
    versions: expect.arrayContaining([
      expect.objectContaining({ revision: 1, protectedConflict: true }),
    ]),
  });
  expect(() =>
    db.command({ ...restore, expectedRevision: 5, commandId: "incompatible" }),
  ).toThrow();
  expect(read().proposal).toBeUndefined();
  db.command({
    ...save,
    keepShot: null,
    expectedRevision: 5,
    commandId: "release",
  });
  publish(db.claim(current.id)!);
  expect(read().edl?.keptMoment).toBeUndefined();
  expect(
    db.editVersions(current.id, 6).find((v) => v.revision === 1),
  ).not.toHaveProperty("protectedConflict");
  db.command({
    ...restore,
    revision: 3,
    expectedRevision: 6,
    commandId: "recover-after-release",
  });
  expect(read().proposal).toBeDefined();
  expect(read().proposal?.keptMoment).toBeUndefined();
});

test("solo una exportación terminada de la edición visible puede anunciarse como lista", () => {
  const p = captionProject(null);
  expect(exportStatus(p, false)).toBe("Lista para ver");
  expect(exportStatus(p, true)).toBe("Sin el borrador");
  for (const status of ["running", "queued", "failed", "cancelled"] as const) {
    const next = { ...p, run: { ...p.run, status } };
    expect(exportStatus(next, false)).toBe("Última exportación");
    expect(exportStatus({ ...next, revision: 4 }, false)).toBe(
      "Exportación anterior",
    );
  }
  expect(exportStatus({ ...p, revision: 4 }, false)).toBe(
    "Exportación anterior",
  );
  expect(exportStatus({ ...p, edl: { ...p.edl!, revision: 2 } }, false)).toBe(
    "Última exportación",
  );
  const receipt = p.output!.receipt!;
  receipt.final = { ...receipt.final, passed: false };
  expect(exportStatus(p, false)).toBe("Última exportación");
  delete p.output!.receipt;
  expect(exportStatus(p, false)).toBe("Última exportación");
  delete p.output;
  expect(exportStatus(p, false)).toBeUndefined();
});

test("an owner's answer range survives an agent photo edit and approval checks the actual pending sound", async () => {
  const { current, base, publish, db, read, sql } = await setup();
  const { answerChoices } = await import("../src/kept-moment");
  const { invoke } = await import("../src/server/agent/headless");
  const original = current.catalog!.clips[0];
  const source = {
    ...original,
    frames: 210,
    voice: [{ inFrame: 35, outFrame: 68 }],
    transcript: [{ inFrame: 40, outFrame: 65, text: "Una mañana de lluvia." }],
  };
  const photo = {
    ...original,
    clipId: "foto",
    hasAudio: false,
    photo: true,
    sourceHash: "foto",
  };
  current.catalog = { ...current.catalog!, clips: [source, photo] };
  const audible = {
    clipId: source.clipId,
    keepOriginalAudio: true,
    muteMusic: true,
  };
  const acts = [
    [{ ...audible, inFrame: 20, outFrame: 55 }],
    [{ ...audible, inFrame: 55, outFrame: 125 }],
    [{ clipId: "foto", inFrame: 0, outFrame: 30, keepOriginalAudio: false }],
  ];
  current.edl = compile({ acts }, current.catalog, 2);
  current.musicFrames = 200;
  publish(current);
  const [mark] = answerChoices(acts.flat(), 0, source);
  const save = {
    ...base,
    action: "save",
    commandId: "guardar-respuesta",
    draft: { acts },
    expectedCatalogHash: current.edl.catalogHash,
    keepAnswer: mark,
  };
  for (const invalid of [
    { ...save, keepShot: 1 },
    { ...save, expectedCatalogHash: "other" },
    { ...save, keepAnswer: { ...mark, sourceHash: "different" } },
    {
      ...save,
      keepAnswer: { ...mark, answer: { ...mark.answer!, inFrame: 40 } },
    },
  ])
    expect(() => db.command(invalid)).toThrow();
  db.command(save);
  publish(db.claim(current.id)!);
  const readOnly = {
    write: false,
    allowExternal: false,
    labels: false,
    transcripts: false,
  };
  const meta = await invoke("project", { projectId: current.id }, readOnly);
  expect(meta).toMatchObject({
    keptMoment: {
      shot: 1,
      movieInFrame: 15,
      movieOutFrame: 48,
      answer: { inFrame: 35, outFrame: 68 },
    },
  });
  expect(JSON.stringify(meta)).not.toMatch(/Una mañana|sourceHash/);
  const candidate = [
    [acts[0][0]],
    [{ ...acts[1][0], cutawayPhotoId: "foto", outFrame: 118 }],
    acts[2],
  ];
  const propose = {
    ...base,
    expectedRevision: 3,
    action: "propose",
    expectedCatalogHash: current.edl.catalogHash,
    commandId: "poner-foto",
    draft: { acts: candidate },
  };
  const proposeOnly = { ...readOnly, proposeOnly: true };
  expect(
    await invoke(
      "command",
      { command: { ...propose, keepAnswer: mark } },
      proposeOnly,
    ),
  ).toMatchObject({ ok: false, error: { code: "proposal_only" } });
  expect(
    await invoke(
      "command",
      {
        command: {
          ...propose,
          draft: {
            acts: [
              [{ ...acts[0][0], keepOriginalAudio: false }],
              ...candidate.slice(1),
            ],
          },
        },
      },
      proposeOnly,
    ),
  ).toMatchObject({ ok: false, error: { code: "kept_moment" } });
  expect(
    await invoke("command", { command: propose }, proposeOnly),
  ).toMatchObject({ ok: true });
  const pending = read();
  expect(pending.proposal?.keptMoment).toEqual(mark);
  const accept = {
    ...base,
    expectedRevision: 3,
    action: "accept",
    commandId: "aprobar",
    proposalId: pending.proposalId,
  };
  const write = sql.prepare("UPDATE projects SET data=? WHERE id=?");
  write.run(
    JSON.stringify({
      ...pending,
      proposal: {
        ...pending.proposal!,
        keptMoment: undefined,
        acts: [
          [{ ...pending.proposal!.acts[0][0], keepOriginalAudio: false }],
          ...pending.proposal!.acts.slice(1),
        ],
      },
    }),
    current.id,
  );
  expect(() => db.command(accept)).toThrow(
    expect.objectContaining({
      reason: expect.stringContaining("respuesta protegida"),
    }),
  );
  expect(read().output?.revision).toBe(3);
  write.run(JSON.stringify(pending), current.id);
  db.command(accept);
  expect(read().edl?.keptMoment).toEqual(mark);
  expect(read().edl?.acts[1][0].cutawayPhotoId).toBe("foto");
});

test("a photo request carries only a saved cut ID until the owner chooses an answer", async () => {
  const { current, base, publish, db, read, sql } = await setup();
  const { proposalAnswerChoices, acceptProposalAnswer } =
    await import("../src/proposal-answer");
  const { answerChoices, keepShot } = await import("../src/kept-moment");
  const original = current.catalog!.clips[0];
  const clip = {
    ...original,
    frames: 220,
    voice: [
      { inFrame: 34, outFrame: 78 },
      { inFrame: 141, outFrame: 152 },
    ],
  };
  const photo = {
    ...original,
    clipId: "foto",
    sourceHash: "foto",
    photo: true,
    hasAudio: false,
  };
  current.catalog = {
    ...current.catalog!,
    clips: [clip, photo, { ...photo, clipId: "otra" }],
  };
  const sound = { clipId: clip.clipId, keepOriginalAudio: true };
  const acts = [
    [{ ...sound, inFrame: 0, outFrame: 60 }],
    [
      {
        ...sound,
        inFrame: 60,
        outFrame: 165,
        muteMusic: true,
        originalReduction: 6 as const,
      },
    ],
    [{ ...sound, inFrame: 165, outFrame: 190 }],
  ];
  current.edl = compile({ acts }, current.catalog, current.revision, false);
  publish(current);
  const selected = "1-0";
  const illustrated = [
    acts[0],
    [{ ...acts[1][0], cutawayPhotoId: "foto" }],
    acts[2],
  ];
  const propose = {
    ...base,
    action: "propose",
    commandId: "photo",
    draft: { acts: illustrated },
    expectedCatalogHash: current.edl.catalogHash,
    reviewAnswerFor: selected,
  };
  const write = sql.prepare("UPDATE projects SET data=? WHERE id=?");
  const replace = (p: Project) => write.run(JSON.stringify(p), current.id);
  const saved = read();
  for (const invalid of [
    { ...propose, draft: { acts } },
    { ...propose, reviewAnswerFor: "0-0" },
    { ...propose, finish: current.finish },
    {
      ...propose,
      draft: {
        acts: [acts[0], [{ ...illustrated[1][0], outFrame: 164 }], acts[2]],
      },
    },
    {
      ...propose,
      draft: {
        acts: [acts[0], [{ ...illustrated[1][0], muteMusic: false }], acts[2]],
      },
    },
    {
      ...propose,
      draft: {
        acts: [
          [{ ...acts[0][0], keepOriginalAudio: false }],
          ...illustrated.slice(1),
        ],
      },
    },
  ]) {
    expect(() => db.agentCommand(invalid)).toThrow();
    expect(read()).toEqual(saved);
  }
  replace({
    ...saved,
    edl: { ...saved.edl!, keptMoment: keepShot(acts[0][0], saved.catalog!) },
  });
  expect(() => db.agentCommand(propose)).toThrow();
  replace(saved);
  db.agentCommand(propose);
  const pending = read();
  expect(pending.proposalReviewAnswerFor).toBe(selected);
  expect(pending.proposal?.acts[1][0].locked).toBe(false);
  expect(pending.edl).toEqual(saved.edl);
  expect(pending.proposal?.keptMoment).toBeUndefined();
  const choices = proposalAnswerChoices(pending);
  expect(choices).toEqual(answerChoices(acts.flat(), 1, clip));
  expect(choices).toHaveLength(2);
  const [context] = proposalAnswerChoices(pending, true);
  expect(context.inFrame).toBe(4);
  expect(context.answer?.mixChanges).toEqual([
    { at: 60, muteMusic: true, originalReduction: 6 },
  ]);
  const accept = acceptProposalAnswer(pending, context, "approve-photo");
  const decline = {
    ...base,
    action: "discard",
    commandId: "drop-photo",
    proposalId: pending.proposalId,
  };
  const plain = { ...decline, action: "accept", commandId: "plain" };
  for (const order of [
    plain,
    { ...accept, expectedRevision: 1 },
    { ...accept, expectedCatalogHash: "old" },
    { ...accept, proposalId: "old" },
    { ...accept, keepAnswer: { ...context, inFrame: 5 } },
    { ...accept, keepAnswer: choices[0], extra: true },
  ]) {
    expect(() => db.command(order)).toThrow();
    expect(read()).toEqual(pending);
  }
  expect(() => db.agentCommand(accept)).toThrow();
  for (const changed of [
    { ...pending, mode: "fixture" as const },
    { ...pending, indexErrors: { [clip.clipId]: "no disponible" } },
    {
      ...pending,
      evidence: {
        [clip.clipId]: {
          provider: "fixture" as const,
          sampling: "",
          sampleFrames: [],
          audioOffsetSamples: 0,
        },
      },
    },
    { ...pending, proposalSource: "history" as const },
    { ...pending, run: { ...pending.run, status: "queued" as const } },
    { ...pending, proposalFinish: { ...pending.finish!, duckDb: 0 } },
    {
      ...pending,
      proposal: {
        ...pending.proposal!,
        acts: [
          [{ ...pending.proposal!.acts[0][0], outFrame: 59 }],
          ...pending.proposal!.acts.slice(1),
        ],
      },
    },
  ] satisfies Project[]) {
    replace(changed);
    expect(proposalAnswerChoices(read(), true)).toEqual([]);
    expect(() => db.command(accept)).toThrow();
    expect(read().proposalId).toBe(pending.proposalId);
  }
  for (const evidence of [
    { voice: [], transcript: null },
    {
      voice: null,
      transcript: [{ inFrame: 55, outFrame: 85, text: "No me grabes." }],
    },
    { voice: [{ inFrame: 50, outFrame: 203 }], transcript: null },
  ]) {
    const catalog: NonNullable<Project["catalog"]> = {
      ...saved.catalog!,
      clips: [{ ...clip, ...evidence }, photo],
    };
    const edl = compile({ acts }, catalog, saved.revision);
    replace({ ...saved, catalog, edl });
    db.agentCommand({
      ...propose,
      expectedCatalogHash: edl.catalogHash,
      commandId: "photo-" + edl.catalogHash,
    });
    const unavailable = read();
    expect(proposalAnswerChoices(unavailable)).toEqual([]);
    expect(() =>
      db.command({
        ...accept,
        proposalId: unavailable.proposalId,
        expectedCatalogHash: edl.catalogHash,
      }),
    ).toThrow();
    expect(read()).toEqual(unavailable);
  }
  const displayed = {
    ...saved,
    edl: compile({ acts: illustrated }, saved.catalog!, saved.revision),
  };
  for (const [id, target] of [
    ["remove", acts],
    [
      "replace",
      [acts[0], [{ ...acts[1][0], cutawayPhotoId: "otra" }], acts[2]],
    ],
  ] as const) {
    replace(displayed);
    db.agentCommand({ ...propose, commandId: id, draft: { acts: target } });
    expect(proposalAnswerChoices(read())).toEqual(choices);
  }
  replace(saved);
  const { reviewAnswerFor, ...ordinary } = propose;
  db.agentCommand({ ...ordinary, commandId: "ordinary-photo" });
  expect(() =>
    db.command({ ...accept, proposalId: read().proposalId }),
  ).toThrow();
  replace(pending);
  db.command(decline);
  expect(read().proposalReviewAnswerFor).toBeUndefined();
  db.agentCommand({ ...propose, commandId: "second-photo" });
  const second = read();
  expect(() => db.command(accept)).toThrow();
  expect(read()).toEqual(second);
  const selectedWithContext = proposalAnswerChoices(second, true)[1];
  expect(selectedWithContext.answer).toMatchObject({
    inFrame: 141,
    outFrame: 152,
  });
  expect(selectedWithContext.outFrame).toBeGreaterThan(choices[1].outFrame);
  const confirmed = acceptProposalAnswer(
    second,
    selectedWithContext,
    "selected-photo",
  );
  const receipt = db.command(confirmed);
  expect(db.command(confirmed)).toEqual(receipt);
  expect(() => db.agentCommand(confirmed)).toThrow();
  const approved = read();
  expect(approved.edl?.keptMoment).toEqual(selectedWithContext);
  expect(approved.edl?.acts[1][0].cutawayPhotoId).toBe("foto");
  expect(approved.proposalReviewAnswerFor).toBeUndefined();
  expect(approved.revision).toBe(saved.revision + 1);
  expect(approved.run).toMatchObject({ status: "queued", operation: "save" });
  expect(approved.output).toEqual(saved.output);
});
