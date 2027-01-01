import { test, expect, vi, onTestFinished } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";
import { matchingIdeas } from "../src/server/editorial/years";
import { compile, hash } from "../src/server/editorial/bounds";
import { sha256 } from "../src/server/archive/files";
import { photoFilm } from "../src/year-film";

test("a private pair becomes a reversible approved edit with one visible transition and no new provider access", async () => {
  const temp = mkdtempSync(join(tmpdir(), "hs-year-film-"));
  const work = join(temp, "work"),
    imports = join(temp, "inputs"),
    album = join(imports, "test");
  mkdirSync(album, { recursive: true });
  vi.stubEnv("WORKSPACE_ROOT", work);
  vi.stubEnv("IMPORT_ROOT", imports);
  vi.stubEnv("MEDIA_CONCURRENCY", "1");
  vi.stubEnv("RENDER_ENGINE", "ffmpeg");
  const network = vi.fn(() => {
    throw Error("No provider calls allowed.");
  });
  vi.stubGlobal("fetch", network);
  onTestFinished(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(temp, { recursive: true, force: true });
  });
  const ff = (...args: string[]) =>
    execFileSync("ffmpeg", [
      "-nostdin",
      "-v",
      "error",
      "-filter_threads",
      "1",
      "-threads",
      "1",
      ...args,
    ]);
  // Historical years here are fictional labels on generated images.
  for (const [name, color] of [
    ["A", "blue"],
    ["B", "red"],
  ]) {
    ff(
      "-f",
      "lavfi",
      "-i",
      "color=c=" + color + ":s=384x216",
      "-vf",
      "drawgrid=width=40:height=40:thickness=2:color=white",
      "-frames:v",
      "1",
      "-threads",
      "1",
      join(album, name + ".png"),
    );
  }
  ff(
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=310:duration=9",
    "-ac",
    "2",
    join(imports, "sample.wav"),
  );
  const db = await import("../src/server/jobs/db");
  const years = await import("../src/server/functions/years.server");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { projectId: id } = db.command({
    action: "create",
    commandId: "first",
    name: "Prueba",
    musicId: hash("sample.wav"),
    folderId: hash("test"),
    photos: true,
    targetFrames: 150,
    finish: {
      color: "silver",
      dissolve: true,
      title: "Original",
      credit: "Editor",
    },
  });
  await processJob(db.claim(id)!);
  const first = db.get(id);
  expect(first.run.status, first.run.error).toBe("succeeded");
  const path = db.artifact(first, first.output!.id);
  const oldDigest = await sha256(path);
  const sql = new DatabaseSync(join(work, "jobs.sqlite"));
  onTestFinished(() => sql.close());
  // Simulate an already-indexed automatic project offline without credentials.
  const p = {
    ...first,
    mode: "automatic" as const,
    consent: false,
    fromGooglePhotos: true,
    limitedUse: false,
  };
  const change = (data: unknown) =>
    sql
      .prepare("UPDATE projects SET data=? WHERE id=?")
      .run(JSON.stringify(data), id);
  change(p);
  const [blue, red] = p.catalog!.clips;
  const entries = [blue, red].map((c, i) => ({
    sourceHash: c.sourceHash,
    year: i ? 1934 : 1939,
    event: "PRIVATE-FESTIVAL",
    place: "PRIVATE-COURTYARD",
    evidence: "PRIVATE-ALBUM",
  }));
  years.editYears({
    projectId: id,
    expectedRevision: 0,
    action: { kind: "import", json: JSON.stringify({ version: 1, entries }) },
  });
  const ideas = years.getYearNotes(id).ideas;
  const idea = ideas.find((candidate) => candidate.kind === "place")!;
  expect(idea.sources).toEqual(
    ideas.find((candidate) => candidate.kind === "event")?.sources,
  );
  const plan = photoFilm(p, idea.sources);
  expect(plan.frames).toBe(216);
  expect(
    plan.acts!.flat().map((c) => [c.clipId, c.inFrame, c.outFrame]),
  ).toEqual([
    [red.clipId, 0, 108],
    [blue.clipId, 0, 54],
    [blue.clipId, 54, 108],
  ]);
  expect(photoFilm(p, idea.sources, true).acts).toBeUndefined();
  const room = { ...p, musicFrames: 360 };
  const slow = photoFilm(room, idea.sources, true);
  expect(slow.frames).toBe(360);
  expect(compile({ acts: slow.acts! }, p.catalog!, 2).durationFrames).toBe(360);
  for (const other of [
    { ...red, photo: false },
    { ...red, hasAudio: true },
    { ...red, proxyId: red.clipId + "-5.mp4" },
    { ...red, frames: 119 },
  ]) {
    const catalog = { ...p.catalog!, clips: [blue, other] } as typeof p.catalog;
    expect(
      photoFilm({ ...room, catalog }, idea.sources, true).acts,
    ).toBeUndefined();
    expect(() => compile({ acts: slow.acts! }, catalog!, 2)).toThrow();
  }
  const tooLong = structuredClone(slow.acts!);
  tooLong[0][0] = { ...tooLong[0][0], outFrame: 181 };
  expect(() => compile({ acts: tooLong }, p.catalog!, 2)).toThrow();
  // A larger notebook can have approximate dates and excluded sources.
  // Only the five documented, eligible photos should reach the draft.
  const additional = [1941, 1929, 1935, 1938, 1945].map((year) => ({
    ...red,
    clipId: hash(["photo", year]),
    sourceHash: hash(["source", year]),
    year,
  }));
  const group: Project = {
    ...p,
    catalog: { ...p.catalog!, clips: [blue, red, ...additional] },
  };
  const [tradition] = matchingIdeas(
    [
      ...entries,
      ...additional.map(({ year, sourceHash }) => ({
        ...entries[0],
        year,
        sourceHash,
        approximate: year === 1938,
        exclude: year === 1945,
      })),
    ],
    group.catalog!,
  );
  const longer = photoFilm(group, tradition.sources);
  expect(longer.frames).toBe(270);
  const checked = compile({ acts: longer.acts! }, group.catalog!, 2);
  expect(checked.acts.flat().map((c) => c.clipId)).toEqual([
    additional[1].clipId,
    red.clipId,
    additional[2].clipId,
    blue.clipId,
    additional[0].clipId,
  ]);
  expect(
    photoFilm({ ...group, musicFrames: 149 }, tradition.sources).error,
  ).toContain("segundo");
  expect(photoFilm(p, [blue.sourceHash, blue.sourceHash]).acts).toBeUndefined();
  expect(photoFilm(p, [red.sourceHash, "absent"]).acts).toBeUndefined();
  expect(
    photoFilm(
      {
        ...p,
        catalog: { ...p.catalog!, clips: [blue, { ...red, photo: false }] },
      },
      idea.sources,
    ).error,
  ).toContain("vídeo");
  const request = {
    projectId: id,
    revision: 1,
    notesRevision: 1,
    runId: p.run.id,
    outputId: p.output!.id,
    catalogHash: p.edl!.catalogHash,
    musicHash: p.grid!.musicHash,
    ideaId: idea.id,
    frames: 216,
    clips: [red.clipId, blue.clipId],
  };
  for (const change of [
    { revision: 2 },
    { runId: "replaced" },
    { notesRevision: 0 },
    { frames: 215 },
    { slow: true },
    { clips: [blue.clipId, red.clipId] },
    { title: "PRIVATE-FESTIVAL" },
  ]) {
    await expect(
      years.approvePhotoFilm({ ...request, ...change }),
    ).rejects.toThrow();
  }
  change({ ...p, proposal: p.edl, proposalId: "existing" });
  await expect(years.approvePhotoFilm(request)).rejects.toThrow(/pendiente/);
  expect(db.get(id).proposalId).toBe("existing");
  change({ ...p, run: { ...p.run, status: "running" } });
  await expect(years.approvePhotoFilm(request)).rejects.toThrow();
  expect(db.get(id).run.status).toBe("running");
  change(p);
  renameSync(path, path + ".old");
  await expect(years.approvePhotoFilm(request)).rejects.toThrow();
  renameSync(path + ".old", path);
  const music = db.artifact(p, p.grid!.musicHash);
  renameSync(music, music + ".old");
  await expect(years.approvePhotoFilm(request)).rejects.toThrow();
  renameSync(music + ".old", music);
  for (const file of [music, path]) {
    const original = readFileSync(file);
    const damaged = Buffer.from(original);
    damaged[Math.floor(damaged.length / 2)] ^= 64;
    writeFileSync(file, damaged);
    try {
      await expect(async () => years.approvePhotoFilm(request)).rejects.toThrow(
        /versión anterior|pista/,
      );
      expect(db.get(id)).toEqual(p);
    } finally {
      writeFileSync(file, original);
    }
  }
  expect(db.get(id)).toEqual(p);
  const inFlight = years.approvePhotoFilm(request);
  years.editYears({
    projectId: id,
    expectedRevision: 1,
    action: { kind: "dismiss", id: idea.id },
  });
  await expect(inFlight).rejects.toThrow(/notas cambiaron/);
  expect(db.get(id)).toEqual(p);
  await expect(
    years.approvePhotoFilm({ ...request, notesRevision: 2 }),
  ).rejects.toThrow();
  years.editYears({
    projectId: id,
    expectedRevision: 2,
    action: { kind: "restore" },
  });
  await expect(years.approvePhotoFilm(request)).rejects.toThrow();
  // Disconnect the imported music and originals. Only local masters survive.
  renameSync(imports, join(temp, "offline"));
  const approved = { ...request, notesRevision: 3 };
  const master = db.artifact(p, red.clipId + "-still.mkv");
  const mov = db.artifact(p, red.clipId + ".mov");
  renameSync(master, master + ".missing");
  renameSync(mov, mov + ".missing");
  await expect(years.approvePhotoFilm(approved)).rejects.toThrow(/fotos/);
  expect(db.get(id)).toEqual(p);
  renameSync(master + ".missing", master);
  // Simulate a replacement while a lossless photo waits for its encoder.
  // No movie or receipt for the other shot may be installed on that run.
  const { deliveryInputs } =
    await import("../src/server/media/delivery-inputs");
  const { preparePhoto } = await import("../src/server/media/photo");
  const signal = new AbortController().signal;
  const media = await deliveryInputs(p, [red], p.grid!.musicHash, signal);
  const record = db.artifact(p, red.clipId + "-photo-encoder.json");
  const previousRecord = readFileSync(record);
  renameSync(master, master + ".safe");
  writeFileSync(
    master,
    readFileSync(db.artifact(p, blue.clipId + "-still.mkv")),
  );
  try {
    await expect(
      preparePhoto(p, temp, red.clipId, signal, media.original(red)),
    ).rejects.toThrow(/huella/);
    expect(readFileSync(record)).toEqual(previousRecord);
  } finally {
    renameSync(master + ".safe", master);
  }
  // A valid but wrong generated movie can survive a cleanup. The still is
  // intact, so rebuild the derivative from the photograph before rendering.
  writeFileSync(mov, readFileSync(db.artifact(p, blue.clipId + ".mov")));
  expect(await years.approvePhotoFilm(approved)).toMatchObject({ revision: 2 });
  await expect(years.approvePhotoFilm(approved)).rejects.toThrow();
  const queued = db.get(id);
  expect(queued.run.operation).toBe("save");
  expect(
    queued.edl!.acts.flat().every((c) => c.locked && !c.keepOriginalAudio),
  ).toBe(true);
  expect(queued.finish).toEqual(plan.finish);
  expect(queued.output).toEqual(first.output);
  await processJob(db.claim(id)!);
  const next = db.get(id);
  expect(next.run.status, next.run.error).toBe("succeeded");
  expect(next.mode).toBe("automatic");
  expect(next.consent).toBe(false);
  expect(next.limitedUse).toBe(false);
  expect(next.usage).toEqual(p.usage);
  expect(network).not.toHaveBeenCalled();
  expect(next.edl).toEqual(queued.edl);
  expect(next.output?.receipt?.final).toMatchObject({
    frames: 216,
    passed: true,
    hasAudio: true,
    decoded: true,
  });
  expect(next.history).toContainEqual(first.output);
  expect(await sha256(path)).toBe(oldDigest);
  expect(next.grid?.musicHash).toBe(p.grid?.musicHash);
  await expect(
    years.approvePhotoFilm({
      ...approved,
      revision: 2,
      runId: next.run.id,
      outputId: next.output!.id,
    }),
  ).rejects.toThrow(/película actual/);
  expect(db.get(id)).toEqual(next);
  const { invoke } = await import("../src/server/agent/headless");
  const exposed = await invoke(
    "project",
    { projectId: id },
    { write: true, allowExternal: false, labels: true, transcripts: true },
  );
  expect(exposed.ok).toBe(true);
  expect(JSON.stringify([next, exposed])).not.toMatch(
    /PRIVATE-|"year":193[49]/,
  );
  expect(readFileSync(join(work, id, "manifest.json"), "utf8")).not.toContain(
    "PRIVATE-",
  );
  const video = ff(
    "-i",
    db.artifact(next, next.output!.id),
    "-vf",
    "scale=1:1:flags=area",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "-",
  );
  expect(video.length).toBe(216 * 3);
  for (let i = 0; i < 216; i++) {
    const [r, g, b] = video.subarray(i * 3, i * 3 + 3);
    expect(i < 108 ? r - b : b - r, "frame " + i).toBeGreaterThan(100);
    expect(g).toBeLessThan(90);
  }
  // Compare every pixel across the artificial act boundary, not just the mean.
  const pair = ff(
    "-i",
    db.artifact(next, next.output!.id),
    "-vf",
    "select=between(n\\,161\\,162),scale=160:90",
    "-fps_mode",
    "passthrough",
    "-pix_fmt",
    "rgb24",
    "-f",
    "rawvideo",
    "-",
  );
  const size = 160 * 90 * 3;
  expect(pair.length).toBe(size * 2);
  const diff =
    pair
      .subarray(0, size)
      .reduce((n, v, i) => n + Math.abs(v - pair[size + i]), 0) / size;
  expect(diff).toBeLessThan(1);
  expect(db.editVersions(id, 2).map((x) => x.revision)).toEqual([1]);
  db.command({
    action: "restoreVersion",
    commandId: "undo",
    projectId: id,
    expectedRevision: 2,
    revision: 1,
  });
  expect(db.get(id).proposal?.acts).toEqual(first.edl!.acts);
  expect(db.get(id).proposalFinish).toEqual(first.finish);
}, 180000);
