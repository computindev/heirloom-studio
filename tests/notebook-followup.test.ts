import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, onTestFinished, test, vi } from "vitest";
import type { Project } from "../src/schemas/commands";
import { compile, hash } from "../src/server/editorial/bounds";
import { mixIdentity, movieId } from "../src/server/render/identity";
import { captionProject } from "./caption-project";

const sha = (value: string) => createHash("sha256").update(value).digest("hex");
const event = "Evento sintético privado";
async function setup() {
  const temp = mkdtempSync(join(tmpdir(), "hs-followup-"));
  const inputs = join(temp, "inputs");
  mkdirSync(join(inputs, "photos"), { recursive: true });
  vi.resetModules();
  vi.stubEnv("WORKSPACE_ROOT", join(temp, "work"));
  vi.stubEnv("IMPORT_ROOT", inputs);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    rmSync(temp, { recursive: true, force: true });
  });
  const db = await import("../src/server/jobs/db");
  const years = await import("../src/server/functions/years.server");
  const api = await import("../src/server/functions/notebook-followup.server");
  const chapters = await import("../src/server/chapters");
  const sql = new DatabaseSync(join(db.root, "jobs.sqlite"));
  onTestFinished(() => sql.close());
  const writeLive = (p: Project) =>
    sql
      .prepare("UPDATE projects SET data=? WHERE id=?")
      .run(JSON.stringify(p), p.id);
  function album(name: string, opening: boolean) {
    const { projectId } = db.command({
      action: "create",
      commandId: name,
      name,
      folderId: db.sources().folders[0].id,
      musicId: "walzer-tender",
      targetFrames: 90,
      photos: true,
      discover: true,
    });
    const p = db.claim(projectId)!;
    const clip = (i: number) => ({
      ...captionProject().catalog!.clips[0],
      clipId: hash([name, i]),
      sourceHash: hash([i, name]),
      frames: 120,
      photo: true,
      hasAudio: false,
      transcript: null,
    });
    const clips = [clip(0), clip(1), clip(2)] as const;
    p.catalog = { version: 1, fps: 30, targetFrames: 90, projectId, clips };
    p.grid = {
      musicHash: sha("music") + ".wav",
      beats: [],
      onsets: [],
      method: "none",
      confidence: null,
    };
    p.musicFrames = 270;
    const edl = compile(
      {
        acts: [0, 1, 0].map((index, i) => [
          {
            clipId: clips[index].clipId,
            inFrame: i === 2 ? 30 : 0,
            outFrame: i === 2 ? 60 : 30,
            keepOriginalAudio: false,
          },
        ]),
      },
      p.catalog,
      p.revision,
    );
    mkdirSync(join(db.root, p.id, "artifacts"), { recursive: true });
    writeFileSync(db.artifact(p, p.grid.musicHash), "music");
    for (const clip of clips)
      writeFileSync(
        db.artifact(p, clip.clipId + "-still.mkv"),
        "unit stand-in",
      );
    if (opening) {
      p.edl = edl;
      publish(p);
    } else
      p.stories = [
        { id: "choice", kind: "sequence", title: "Prueba", detail: "", edl },
      ];
    expect(db.update(p, "succeeded")).toBe(true);
    return db.get(p.id);
  }
  // The store tests exercise edition/receipt identity. Playwright renders the actual movies.
  function publish(p: Project, copy = "") {
    const content = p.id + p.revision + copy;
    const renderKey = hash(content);
    const digest = sha(content);
    const frames = p.edl!.durationFrames;
    const id = movieId(renderKey, "libx264", digest);
    p.output = {
      revision: p.revision,
      id,
      frames,
      receipt: {
        ...captionProject().output!.receipt!,
        backend: "libx264",
        renderKey,
        mixId: mixIdentity(p.musicId, p.grid!.musicHash, p.edl!.acts),
        final: {
          ...captionProject().output!.receipt!.final,
          frames,
          sha256: digest,
        },
      },
    };
    writeFileSync(db.artifact(p, id), content);
  }
  const a = album("Apertura", true),
    b = album("Fotos nuevas", false);
  const note = (p: Project, i: number, year: number, label = event) => ({
    sourceHash: p.catalog!.clips[i].sourceHash,
    event: label,
    year,
    month: 5,
    day: 9 - i,
    evidence: "Ficha reservada " + i,
  });
  const edit = (p: Project, action: unknown) =>
    years.editYears({
      projectId: p.id,
      expectedRevision: years.getYearNotes(p.id).revision,
      action,
    });
  const allow = (p: Project, i: number, enabled = true) =>
    edit(p, {
      kind: "albumEvent",
      sourceHash: p.catalog!.clips[i].sourceHash,
      enabled,
    });
  const home = (p: Project, show = true) => edit(p, { kind: "home", show });
  const prepare = () => {
    edit(a, { kind: "save", entry: note(a, 0, 1991) });
    for (const i of [0, 1, 2])
      edit(b, {
        kind: "save",
        entry: note(b, i, 2005, i === 2 ? "Otra cosa" : event.toUpperCase()),
      });
    for (const p of [a, b]) {
      home(p);
      allow(p, 0);
    }
    allow(b, 1);
    allow(b, 2);
  };
  return {
    db,
    years,
    api,
    chapters,
    a,
    b,
    sql,
    writeLive,
    note,
    edit,
    allow,
    home,
    prepare,
    publish,
  };
}

test("Home requires both notebooks, a source in the exact published opening, and two authorized newer photos", async () => {
  const { db, api, a, b, prepare, home, allow, edit, note, writeLive, sql } =
    await setup();
  expect(api.featuredFollowup()).toBeNull();
  const original = db.get(a.id);
  const { invoke } = await import("../src/server/agent/headless");
  const { candidates } = await import("../src/tv/library");
  const publicView = async () => ({
    tv: candidates(),
    catalog: await invoke(
      "catalog",
      { projectId: a.id },
      { write: true, allowExternal: false, labels: true, transcripts: true },
    ),
  });
  const before = await publicView();
  expect(before.catalog.ok).toBe(true);
  prepare();
  const idea = api.featuredFollowup()!;
  expect(idea).toMatchObject({
    openingId: a.id,
    projectId: b.id,
    olderYear: 1991,
    newerYear: 2005,
    count: 2,
  });
  expect(JSON.stringify(idea)).not.toMatch(/sintético|reservada/i);
  const evidence = api.reviewFollowup(idea)!;
  expect(evidence.photos.map((x) => x.sourceHash)).toEqual(
    [1, 0].map((i) => note(b, i, 2005).sourceHash),
  );
  expect(evidence.older.sourceHash).toBe(note(a, 0, 1991).sourceHash);
  expect(await publicView()).toEqual(before);
  for (const p of [a, b]) {
    home(p, false);
    expect(api.featuredFollowup()).toBeNull();
    home(p);
  }
  allow(b, 1, false);
  expect(api.reviewFollowup(idea)).toBeNull();
  allow(b, 1);
  allow(a, 0, false);
  edit(a, { kind: "save", entry: note(a, 2, 1991) });
  allow(a, 2);
  expect(api.featuredFollowup()).toBeNull(); // Present in the catalog, absent from the cut.
  allow(a, 0);
  const changed = structuredClone(original);
  changed.edl = {
    ...changed.edl!,
    acts: changed.edl!.acts.map((act) => {
      const [first, ...rest] = act;
      return [{ ...first, clipId: a.catalog!.clips[2].clipId }, ...rest];
    }),
  };
  writeLive(changed);
  expect(api.featuredFollowup()).toBeNull(); // Live draft and completed publication disagree.
  writeLive(original);
  sql.prepare("UPDATE published_films SET data='{}' WHERE project=?").run(a.id);
  expect(api.featuredFollowup()).toBeNull();
});

test("stale decisions fail, dismissal survives another read, and only reviewed photos reach a separate chapter preview", async () => {
  const {
    api,
    db,
    chapters,
    years,
    a,
    b,
    prepare,
    allow,
    edit,
    publish,
    note,
  } = await setup();
  prepare();
  const key = api.featuredFollowup()!;
  const current = () => api.reviewFollowup(key)!;
  const decision = () => ({
    openingId: a.id,
    projectId: b.id,
    id: key.id,
    review: current().review,
  });
  const filmRequest = () => ({
    projectId: b.id,
    revision: b.revision,
    notesRevision: years.getYearNotes(b.id).revision,
    runId: b.run.id,
    outputId: null,
    catalogHash: hash(b.catalog),
    musicHash: b.grid!.musicHash,
    frames: 216,
    clips: current().photos.map(
      (x) => b.catalog!.clips[x.clipNumber - 1].clipId,
    ),
    followup: { openingId: a.id, id: key.id, review: current().review },
  });
  const baseline = chapters.readStory(db.root, a.id);
  const oldFilm = filmRequest(),
    oldDecision = decision();
  edit(a, {
    kind: "save",
    entry: { ...note(a, 0, 1991), evidence: "Ficha corregida" },
  });
  await expect(years.approvePhotoFilm(oldFilm)).rejects.toThrow();
  expect(() => api.dismissFollowup(oldDecision)).toThrow();
  expect(db.get(b.id).edl).toBeUndefined();
  allow(a, 0);
  await expect(years.approvePhotoFilm(oldFilm)).rejects.toThrow();
  api.dismissFollowup(decision());
  expect(api.featuredFollowup()).toBeNull();
  expect(api.reviewFollowup(key)).toBeNull();
  edit(b, { kind: "restore" });
  expect(current().photos).toHaveLength(2);
  const pendingSave = years.approvePhotoFilm(filmRequest());
  allow(a, 0, false);
  await expect(pendingSave).rejects.toThrow();
  expect(db.get(b.id).edl).toBeUndefined();
  allow(a, 0);
  const request = filmRequest();
  const oldPath = db.artifact(a, a.output!.id);
  const originalBytes = readFileSync(oldPath);
  writeFileSync(oldPath, "damaged");
  await expect(years.approvePhotoFilm(request)).rejects.toThrow();
  expect(db.get(b.id).edl).toBeUndefined();
  writeFileSync(oldPath, originalBytes);
  await expect(
    years.approvePhotoFilm({ ...request, clips: request.clips.toReversed() }),
  ).rejects.toThrow();
  expect(await years.approvePhotoFilm(request)).toMatchObject({
    projectId: b.id,
  });
  expect(db.get(a.id)).toEqual(a);
  expect(chapters.readStory(db.root, a.id)).toEqual(baseline);
  const queued = db.claim(b.id)!;
  expect(queued.edl?.acts.flat().map((c) => c.clipId)).toEqual([
    request.clips[0],
    request.clips[1],
    request.clips[1],
  ]);
  publish(queued);
  expect(db.update(queued, "succeeded")).toBe(true);
  expect(current().proposal?.next.movieId).toBe(queued.output!.id);
  const stale = decision();
  allow(b, 1, false);
  await expect(api.previewFollowup(stale)).rejects.toThrow();
  allow(b, 1);
  await expect(api.previewFollowup(stale)).rejects.toThrow();
  const firstSelection = decision();
  await api.previewFollowup(firstSelection);
  const pending = chapters.readStory(db.root, a.id);
  expect(pending.chapters).toEqual([]);
  expect(pending.proposal?.first?.movieId).toBe(a.output!.id);
  expect(pending.proposal?.next?.movieId).toBe(queued.output!.id);
  expect(api.featuredFollowup()).toBeNull();
  expect(JSON.stringify([pending, db.get(a.id), db.get(b.id)])).not.toMatch(
    /sintético|reservada|corregida/i,
  );
  expect(
    readFileSync(join(db.root, b.id, "manifest.json"), "utf8"),
  ).not.toMatch(/sintético|reservada/i);

  const approvePending = {
    projectId: a.id,
    expectedVersion: pending.version,
    proposalId: pending.proposal!.id,
    decision: "approve" as const,
  };
  expect(
    await chapters.resolveChapter(db.root, a.id, 1, pending.proposal!.id),
  ).toBe(db.artifact(queued, queued.output!.id));
  const notesFile = join(db.root, "private-years.sqlite");
  renameSync(notesFile, notesFile + ".offline");
  try {
    expect(chapters.reviewStatus(db.root, a.id).notebook).toBe("expired");
    await expect(
      chapters.resolveChapter(db.root, a.id, 1, pending.proposal!.id),
    ).rejects.toThrow();
    await expect(
      chapters.decideChapter(db.root, approvePending),
    ).rejects.toThrow();
  } finally {
    renameSync(notesFile + ".offline", notesFile);
  }
  const inFlight = chapters.decideChapter(db.root, approvePending);
  allow(a, 0, false);
  await expect(inFlight).rejects.toThrow(/cuaderno|permisos/);
  for (const i of [0, 1])
    await expect(
      chapters.resolveChapter(db.root, a.id, i, pending.proposal!.id),
    ).rejects.toThrow();
  await expect(
    chapters.decideChapter(db.root, approvePending),
  ).rejects.toThrow();
  allow(a, 0);
  await expect(
    chapters.decideChapter(db.root, approvePending),
  ).rejects.toThrow();
  allow(b, 1, false);
  const cleanup = { ...approvePending, decision: "dismiss" as const };
  const cleared = await chapters.decideChapter(db.root, cleanup);
  expect(cleared.chapters).toEqual([]);
  expect(api.reviewFollowup(key)).toBeNull();
  expect(years.getYearNotes(b.id, true).followups).toEqual([]);
  allow(b, 1);
  expect(await chapters.decideChapter(db.root, cleanup)).toEqual(cleared);
  expect(years.getYearNotes(b.id, true).followups).toMatchObject([
    { id: key.id, openingId: a.id },
  ]);
  expect(current().proposal?.next.movieId).toBe(queued.output!.id);
  await expect(api.previewFollowup(firstSelection)).rejects.toThrow();
  expect(api.featuredFollowup()).toBeNull(); // A fresh review is available explicitly in Clips.
  await expect(
    chapters.resolveChapter(db.root, a.id, 1, pending.proposal!.id),
  ).rejects.toThrow();
  await expect(
    chapters.decideChapter(db.root, approvePending),
  ).rejects.toThrow();
  await api.previewFollowup(decision());
  const fresh = chapters.readStory(db.root, a.id);
  expect(fresh.proposal!.id).not.toBe(pending.proposal!.id);
  expect(fresh.chapters).toEqual([]);
  expect(
    await chapters.resolveChapter(db.root, a.id, 1, fresh.proposal!.id),
  ).toBe(db.artifact(queued, queued.output!.id));
  await chapters.decideChapter(db.root, {
    projectId: a.id,
    expectedVersion: fresh.version,
    proposalId: fresh.proposal!.id,
    decision: "dismiss",
  });
  allow(b, 1, false);
  allow(b, 1);
  expect(api.reviewFollowup(key)).toBeNull(); // A valid rejection of these editions persists.
  expect(years.getYearNotes(b.id, true).followups).toEqual([]);
  expect(api.featuredFollowup()).toBeNull();

  const reexport = (p: Project, copy: string) => {
    db.command({
      action: "render",
      commandId: copy,
      projectId: p.id,
      expectedRevision: p.revision,
    });
    const job = db.claim(p.id)!;
    publish(job, copy);
    expect(db.update(job, "succeeded")).toBe(true);
    return db.get(p.id);
  };
  const revised = reexport(queued, "otra copia");
  expect(current().proposal?.next.movieId).toBe(revised.output!.id);
  const newDecision = decision();
  const racing = api.previewFollowup(newDecision);
  const changed = reexport(a, "apertura nueva");
  await expect(racing).rejects.toThrow();
  expect(chapters.readStory(db.root, a.id).proposal).toBeUndefined();
  await expect(api.previewFollowup(newDecision)).rejects.toThrow();
  await api.previewFollowup(decision());
  const second = chapters.readStory(db.root, a.id);
  const later = reexport(a, "apertura posterior");
  const approved = await chapters.decideChapter(db.root, {
    projectId: a.id,
    expectedVersion: second.version,
    proposalId: second.proposal!.id,
    decision: "approve",
  });
  expect(approved.chapters.map((c) => c.movieId)).toEqual([
    changed.output!.id,
    revised.output!.id,
  ]);
  expect(db.get(a.id).output!.id).toBe(later.output!.id);
  allow(b, 0, false);
  expect(await chapters.resolveChapter(db.root, a.id, 1)).toBe(
    db.artifact(revised, revised.output!.id),
  );
  expect(
    await chapters.decideChapter(db.root, {
      projectId: a.id,
      expectedVersion: second.version,
      proposalId: second.proposal!.id,
      decision: "approve",
    }),
  ).toEqual(approved);
  expect(api.featuredFollowup()).toBeNull();
});

test("opening an exact Home idea keeps it reachable in Clips and skips it on Home", async () => {
  const { api, years, prepare, a, b, allow, edit } = await setup();
  prepare();
  const card = api.featuredFollowup()!;
  expect(years.getYearNotes(b.id, true).followups).toHaveLength(1);
  api.openFollowup(card);
  expect(api.featuredFollowup()).toBeNull();
  expect(years.getYearNotes(b.id, true).followups).toMatchObject([
    { id: card.id, openingId: a.id, olderYear: 1991, newerYear: 2005 },
  ]);
  allow(a, 0, false);
  expect(years.getYearNotes(b.id, true).followups).toEqual([]);
  allow(a, 0);
  const again = api.reviewFollowup(card)!;
  api.dismissFollowup(again);
  expect(years.getYearNotes(b.id, true).followups).toEqual([]);
  edit(b, { kind: "restore" });
  expect(api.featuredFollowup()).toBeNull();
  expect(years.getYearNotes(b.id, true).followups).toHaveLength(1);
});
