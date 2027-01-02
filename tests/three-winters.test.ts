import { expect, test } from "vitest";
import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  existsSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { hash } from "../src/server/editorial/bounds";
import { editingDigest, editingFiles } from "../src/server/media/editing-files";
import * as db from "../src/server/jobs/db";
import {
  getYearNotes,
  editYears,
  firstAlbumTradition,
  anotherAlbumYear,
} from "../src/server/functions/years.server";

test("a three-year film checks all three private decisions and its own copies before registration", async () => {
  mkdirSync(join(db.imports, "album"), { recursive: true });
  const event = "Nombre que debe quedar en las notas";
  function album(year: number) {
    const { projectId } = db.command({
      action: "create",
      commandId: String(year),
      name: "Nombre privado " + year,
      folderId: db.sources().folders[0].id,
      musicId: "walzer-tender",
      targetFrames: 90,
      photos: true,
      discover: true,
    });
    const p = db.claim(projectId)!;
    const clipId = hash(year),
      sourceHash = hash([year]);
    const clip = {
      clipId,
      sourceHash,
      frames: 120,
      photo: true,
      hasAudio: false,
      proxyId: clipId + "-6.mp4",
      keyframeIds: [1, 2, 3].map((i) => clipId + "-6-" + i + ".jpg"),
      description: "Familia, " + year,
      transcript: null,
      voice: null,
      laughter: null,
      emotionScore: null,
      visualQuality: null,
    };
    p.catalog = {
      projectId,
      version: 1,
      fps: 30,
      targetFrames: 90,
      clips: [clip],
    };
    p.format = "wide";
    const sums = new Map<string, string>();
    mkdirSync(db.artifact(p, ""), { recursive: true });
    for (const id of editingFiles(clip)) {
      writeFileSync(db.artifact(p, id), id);
      sums.set(id, createHash("sha256").update(id).digest("hex"));
    }
    p.editingDigests = { [clipId]: editingDigest(clip, (id) => sums.get(id)!) };
    p.evidence = {
      [clipId]: {
        sampling: "rgb",
        audioOffsetSamples: 0,
        provider: "local",
        sampleFrames: [18, 60, 102],
      },
    };
    db.update(p, "succeeded");
    const edit = (action: unknown) =>
      editYears({
        projectId,
        expectedRevision: getYearNotes(projectId).revision,
        action,
      });
    edit({
      kind: "save",
      entry: { year, sourceHash, event, evidence: "Nota de casa" },
    });
    const allow = (enabled: boolean) =>
      edit({ kind: "albumEvent", sourceHash, enabled });
    allow(true);
    return { p, clip, allow };
  }
  const a = album(1981),
    c = album(2003);
  const pair = firstAlbumTradition(a.p.id)!;
  const b = album(1994);
  const request = {
    projectId: a.p.id,
    peer: pair.peer,
    id: pair.id,
    review: pair.review,
  };
  const open = () => anotherAlbumYear(request);
  expect(open()?.sources.map((s) => s.year)).toEqual([1981, 1994, 2003]);
  expect(open()?.film?.third).toBe(b.p.id);
  const { saveAlbumFilm, checkAlbumFilm } =
    await import("../src/server/functions/album-film.server");
  const review = () => ({ ...request, ...open()!.film!, slow: false });
  const first = review();
  const copy = (stamp: ReturnType<typeof review>) => saveAlbumFilm(stamp);
  expect(await checkAlbumFilm(first)).toEqual(
    [a, b, c].map(
      ({ clip }) =>
        "data:image/jpeg;base64," +
        Buffer.from(clip.keyframeIds[1]).toString("base64"),
    ),
  );
  const interrupted = new AbortController();
  interrupted.abort();
  await expect(checkAlbumFilm(first, interrupted.signal)).rejects.toThrow();
  await expect(
    copy({ ...first, filmReview: "1".repeat(64) }),
  ).rejects.toThrow();
  b.allow(false);
  await expect(checkAlbumFilm(first)).rejects.toThrow();
  await expect(copy(first)).rejects.toThrow();
  b.allow(true);
  await expect(copy(first)).rejects.toThrow();
  const revised = review();
  const changed = db.artifact(b.p, b.clip.keyframeIds[1]);
  writeFileSync(changed, "changed");
  await expect(checkAlbumFilm(revised)).rejects.toThrow(/copia de edición/);
  await expect(copy(revised)).rejects.toThrow();
  writeFileSync(changed, b.clip.keyframeIds[1]);
  const preview = checkAlbumFilm(revised);
  const pending = copy(revised);
  b.allow(false);
  await Promise.all([
    expect(pending).rejects.toThrow(),
    expect(preview).rejects.toThrow(),
  ]);
  expect(db.projects()).toHaveLength(3);
  b.allow(true);
  const fresh = review();
  const snapshot = db.projects();
  const [one, two] = await Promise.all([copy(fresh), copy(fresh)]);
  expect(two).toEqual(one);
  expect(db.projects()).toHaveLength(4);
  expect(db.projects().filter((p) => p.id !== one.projectId)).toEqual(snapshot);
  const film = db.get(one.projectId);
  expect(film).toMatchObject({
    mode: "manual",
    localOnly: true,
    consent: false,
    targetFrames: 324,
    run: { status: "queued" },
    archive: { originals: false },
  });
  expect(film.edl?.acts.flat().map((a) => a.clipId)).toEqual([
    a.clip.clipId,
    b.clip.clipId,
    c.clip.clipId,
  ]);
  expect(JSON.stringify(film)).not.toMatch(
    /Nombre privado|en las notas|Nota de casa|Familia, /,
  );
  expect(getYearNotes(film.id).entries).toEqual([]);
  expect(db.sources().folders).toHaveLength(1);
  const files = db.artifact(film, "");
  expect(readdirSync(files)).toHaveLength(15);
  const detached = db.artifact(film, b.clip.keyframeIds[1]);
  writeFileSync(changed, "other");
  expect(readFileSync(detached, "utf8")).toBe(b.clip.keyframeIds[1]);
  // A successful approval may lose its response. Find its receipt before
  // requiring the old project's media, but never after withdrawal.
  await expect(copy(fresh)).resolves.toEqual(one);
  await expect(copy({ ...fresh, slow: true })).rejects.toThrow();
  await expect(checkAlbumFilm(fresh)).rejects.toThrow();
  b.allow(false);
  expect(existsSync(detached)).toBe(true);
  await expect(copy(fresh)).rejects.toThrow();
  const sql = new DatabaseSync(join(db.root, "jobs.sqlite"));
  try {
    expect(sql.prepare("select * from recovery_stages").all()).toHaveLength(0);
  } finally {
    sql.close();
  }
});
