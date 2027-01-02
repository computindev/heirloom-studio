import { test, expect, vi } from "vitest";
import { momentUrl } from "../src/clip-search";
import { listenMoment } from "../src/server/functions/media.server";
import * as space from "../src/server/archive/files";
import * as passage from "../src/server/media/passage";
import { DatabaseSync } from "node:sqlite";
import { execFileSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
  statSync,
} from "node:fs";
import { join } from "node:path";
import * as db from "../src/server/jobs/db";
import { editYears, getYearNotes } from "../src/server/functions/years.server";
import {
  currentYearPassage,
  lookupLibrary,
} from "../src/server/functions/finder.server";
import { twoRecordings } from "../src/server/functions/two-recordings.server";
import { hash } from "../src/server/editorial/bounds";
import { probe } from "../src/server/media/process";
import { viewingTags } from "../src/server/media/metadata";
import { createHash } from "node:crypto";
import { editingDigest, editingFiles } from "../src/server/media/editing-files";

// Colors and distinct pulses before, inside and after each selected passage.
// Real dates and personal media never participate in this contract.
test("two separate recordings keep only the marked sound and picture, across a silent, undated break", async () => {
  mkdirSync(join(db.imports, "pruebas"), { recursive: true });
  function album(
    year: number,
    words: string,
    start: number,
    length: number,
    color: string,
    tone: number,
  ) {
    const { projectId } = db.command({
      action: "create",
      commandId: String(year),
      name: "Proyecto privado " + year,
      folderId: db.sources().folders[0].id,
      musicId: "walzer-tender",
      targetFrames: 90,
      discover: true,
      protectVoices: true,
    });
    const p = db.claim(projectId)!;
    const clipId = hash(year),
      sourceHash = hash([year]);
    const clip = {
      clipId,
      sourceHash,
      frames: 120,
      hasAudio: true,
      photo: false,
      proxyId: clipId + "-2.mp4",
      keyframeIds: [1, 2, 3].map((n) => clipId + "-2-" + n + ".jpg"),
      description: "texto que no se exporta",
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
    const file = (suffix: string) => db.artifact(p, clipId + suffix);
    mkdirSync(db.artifact(p, ""), { recursive: true });
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=white:s=320x180:r=30:d=4",
      "-f",
      "lavfi",
      "-i",
      `aevalsrc='0.30*sin(2*PI*t*if(between(n,${start * 1600},${(start + length) * 1600 - 1}),${tone},1600))':s=48000:d=4`,
      "-map",
      "0:v",
      "-vf",
      `drawbox=c=${color}:t=fill:enable='between(n,${start},${start + length - 1})'`,
      "-threads",
      "1",
      "-metadata",
      "title=texto personal",
      "-c:v",
      "libx264",
      "-pix_fmt",
      "yuv420p",
      file(".mov"),
      "-map",
      "1:a",
      "-ac",
      "2",
      "-ar",
      "48000",
      "-c:a",
      "pcm_s16le",
      file(".wav"),
    ]);
    for (const name of [clip.proxyId, ...clip.keyframeIds])
      writeFileSync(db.artifact(p, name), name);
    const sums = new Map(
      editingFiles(clip).map((n) => [
        n,
        createHash("sha256")
          .update(readFileSync(db.artifact(p, n)))
          .digest("hex"),
      ]),
    );
    p.editingDigests = { [clipId]: editingDigest(clip, (n) => sums.get(n)!) };
    db.update(p, "succeeded");
    const edit = (action: unknown) =>
      editYears({
        projectId,
        expectedRevision: getYearNotes(projectId).revision,
        action,
      });
    edit({
      kind: "save",
      entry: {
        year,
        sourceHash,
        event: "Celebración privada",
        evidence: "Archivo familiar",
      },
    });
    const mark = () =>
      edit({
        kind: "markVoice",
        mark: { sourceHash, inFrame: start, outFrame: start + length, words },
      });
    mark();
    return {
      projectId,
      clipId,
      file,
      mark,
      remove: () => edit({ kind: "unmarkVoice", sourceHash }),
    };
  }
  const a = album(1986, "Mira la luna", 40, 31, "red", 330);
  const b = album(1993, "Mira la luna y el mar", 13, 61, "blue", 550);
  const other = album(1997, "y el mar", 65, 20, "green", 660);
  const clue = {
    query: "mira la luna",
    compareYears: true as const,
    includeYearNotes: false,
  };
  const pick = (query = clue.query) => {
    const result = lookupLibrary({ ...clue, query });
    if (!result || !("matches" in result)) throw Error();
    return result.matches.map((m) => ("yearReview" in m ? m.yearReview! : ""));
  };
  const choices = () => {
    const [first, second] = pick();
    return { clue, first, second };
  };
  const request = choices();
  const old = db.projects();
  // A pinned cross-year audition rechecks the files after encoding. Simulate
  // replacement in the interval between reading the receipt and returning bytes.
  const clip = db.get(a.projectId).catalog!.clips[0];
  const url =
    momentUrl(
      "/api/media/" + a.projectId + "/" + clip.proxyId,
      a.clipId,
      40,
      71,
    ) +
    "&yearReview=" +
    request.first;
  const oldWav = readFileSync(a.file(".wav"));
  const changedDuringRead = vi
    .spyOn(passage, "renderPassage")
    .mockImplementationOnce(async () => {
      writeFileSync(a.file(".wav"), readFileSync(b.file(".wav")));
      return Buffer.from("prepared synthetic bytes");
    });
  try {
    const stale = await listenMoment(
      new Request("http://localhost" + url, {
        headers: { "X-Heirloom-Selection": hash([url, hash(clip)]) },
      }),
      a.projectId,
      clip.proxyId,
    );
    expect(changedDuringRead).toHaveBeenCalledOnce();
    expect(stale.status).toBe(404);
  } finally {
    changedDuringRead.mockRestore();
    writeFileSync(a.file(".wav"), oldWav);
  }

  const run = (data: unknown) =>
    twoRecordings(data, new AbortController().signal);
  // An unrelated edit touches another notebook-bearing project's timestamp
  // while Studio is validating the originals. Make it the oldest project.
  const background = new DatabaseSync(join(db.root, "jobs.sqlite"));
  const update = background.prepare("UPDATE projects SET data=? WHERE id=?");
  const third = db.get(other.projectId);
  const setOther = (project: typeof third) =>
    update.run(JSON.stringify(project), other.projectId);
  const pending = run(request);
  let film: Response;
  try {
    setOther({ ...third, updated: 0 });
    film = await pending;
    expect(film.status).toBe(200);
    expect(choices()).toEqual(request);
  } finally {
    setOther(third);
  }
  expect(film.headers.get("Cache-Control")).toContain("no-store");
  expect(film.headers.get("Content-Type")).toBe("video/mp4");
  const prepared = film.headers.get("X-Heirloom-Review");
  expect(prepared).toMatch(/^[0-9a-f]{64}$/);
  const receipt = film.headers.get("X-Heirloom-Pair");
  expect(receipt).toMatch(/^[0-9a-f-]{36}$/);
  const keep = { ...request, prepared, keep: receipt };
  const record = Buffer.from(await film.arrayBuffer());
  const tmp = mkdtempSync(join(db.root, "play-")),
    movie = join(tmp, "test.mp4");
  writeFileSync(movie, record);
  expect(record.includes(Buffer.from("texto personal"))).toBe(false);
  const report = await probe(movie);
  expect(viewingTags(report)).toBe(true);
  expect(Number(report.video!.nb_frames)).toBe(137);
  expect(Number(report.audio!.duration_ts)).toBe(137 * 1600);
  const decode = (args: string[]) =>
    execFileSync("ffmpeg", ["-v", "error", "-i", movie, ...args, "-"], {
      maxBuffer: 2000000,
    });
  const video = decode([
    "-vf",
    "crop=32:32:106:106,scale=1:1,format=rgb24",
    "-f",
    "rawvideo",
  ]);
  const pcm = decode(["-vn", "-ac", "1", "-ar", "48000", "-f", "s16le"]);
  for (let i = 0; i < 137; i++) {
    const [red, , blue] = video.subarray(i * 3, i * 3 + 3);
    if (i < 31) expect(red - blue).toBeGreaterThan(170);
    else if (i >= 76) expect(blue - red).toBeGreaterThan(170);
    else expect(Math.max(red, blue)).toBeLessThan(65);
    if ([0, 30, 31, 75, 76, 136].includes(i)) continue;
    let crossings = 0,
      peak = 0;
    for (let j = 1600 * i; j < 1600 * (i + 1); j++) {
      const sample = pcm.readInt16LE(2 * j);
      peak = Math.max(peak, Math.abs(sample));
      if (sample > 0 && pcm.readInt16LE(2 * j - 2) <= 0) crossings++;
    }
    if (i < 31 || i >= 76)
      expect(
        Math.abs(crossings - (i < 31 ? 330 : 550) / 30),
      ).toBeLessThanOrEqual(1);
    else expect(peak).toBeLessThan(15);
  }
  expect((await run({ ...request, prepared })).status).toBe(204);
  const { listPairs, readPair, removePair } =
    await import("../src/server/media/private-pairs");
  expect(listPairs(db.root)).toEqual([]);
  for (const wrong of [
    { ...keep, keep: "61a00000-0000-4000-8000-000000000001" },
    { ...keep, prepared: hash(23) },
    { ...keep, prepared: undefined },
    { ...keep, bytes: record.toString("base64") },
  ])
    expect((await run(wrong)).ok).toBe(false);
  expect(listPairs(db.root)).toEqual([]);
  const clock = vi.spyOn(Date, "now").mockReturnValue(Date.now() + 31 * 60_000);
  try {
    expect((await run(keep)).status).toBe(410);
  } finally {
    clock.mockRestore();
  }
  const changedBeforeCommit = vi
    .spyOn(space, "enoughSpace")
    .mockImplementationOnce(async () => {
      writeFileSync(a.file(".wav"), readFileSync(b.file(".wav")));
    });
  try {
    expect((await run(keep)).status).toBe(409);
    expect(changedBeforeCommit).toHaveBeenCalledOnce();
    expect(listPairs(db.root)).toEqual([]);
  } finally {
    changedBeforeCommit.mockRestore();
    writeFileSync(a.file(".wav"), oldWav);
  }
  const results = await Promise.all([run(keep), run(keep)]);
  expect(results.map((r) => r.status)).toEqual([200, 200]);
  const [{ id }, duplicate] = await Promise.all(results.map((r) => r.json()));
  expect(duplicate.id).toBe(id);
  expect(statSync(join(db.root, "private-pairs.sqlite")).mode & 0o777).toBe(
    0o600,
  );
  const { candidates } = await import("../src/tv/library");
  expect(candidates()).toEqual([]);
  expect(listPairs(db.root)).toEqual([{ id, number: 1, frames: 137 }]);
  const digest = createHash("sha256").update(record).digest("hex");
  expect(readPair(db.root, id)?.sha256).toBe(digest);
  expect(Buffer.from(readPair(db.root, id)!.bytes)).toEqual(record);
  // A fresh process reopens the saved film with no Finder receipt or search.
  const restarted = execFileSync(process.execPath, [
    "--import",
    "tsx",
    "--input-type=module",
    "-e",
    `import { readPair } from "./src/server/media/private-pairs.ts";
     import { createHash } from "node:crypto";
     const pair = readPair(process.argv[1], process.argv[2]);
     process.stdout.write(createHash("sha256").update(pair.bytes).digest("hex"));`,
    db.root,
    id,
  ]);
  expect(restarted.toString()).toBe(digest);
  // A background copy with no notes is still a conflicting source. It
  // invalidates even the unmodified partner when viewed in another tab.
  const copyId = "62930000-0000-4000-8000-000000000001";
  const copy = {
    ...third,
    id: copyId,
    catalog: {
      ...db.get(a.projectId).catalog!,
      projectId: copyId,
    },
  };
  const partner = () =>
    currentYearPassage(request.second, b.projectId, b.clipId, 13, 74);
  expect(partner()).toBe(true);
  background
    .prepare("INSERT INTO projects(id,data) VALUES (?,?)")
    .run(copy.id, JSON.stringify(copy));
  try {
    expect(partner()).toBe(false);
    expect((await run({ ...request, prepared })).status).toBe(409);
    expect(pick()).toEqual([]);
  } finally {
    background.prepare("DELETE FROM projects WHERE id=?").run(copy.id);
    background.close();
  }
  expect(partner()).toBe(true);
  expect(db.projects()).toEqual(old);
  for (const wrong of [
    { ...request, prepared: hash(23) },
    { ...request, second: request.first },
    { ...request, first: request.second, second: request.first },
    { ...request, second: pick("y el mar")[1] },
    { ...request, clue: { ...clue, query: "luz" } },
    { ...request, clue: { ...clue, compareYears: false } },
    { ...request, year: 1986 },
    { ...request, inFrame: 0 },
  ])
    expect((await run(wrong)).ok).toBe(false);
  const path = a.file(".wav"),
    original = readFileSync(path);
  writeFileSync(path, readFileSync(b.file(".wav")));
  expect((await run(request)).ok).toBe(false);
  expect((await run({ ...request, prepared })).ok).toBe(false);
  expect((await run(keep)).status).toBe(409);
  writeFileSync(path, original);
  const loading = run(request);
  b.remove();
  expect((await loading).ok).toBe(false);
  expect((await run({ ...request, prepared })).ok).toBe(false);
  expect((await run(keep)).status).toBe(409);
  expect(Buffer.from(readPair(db.root, id)!.bytes)).toEqual(record);
  const shelf = new DatabaseSync(join(db.root, "private-pairs.sqlite"));
  shelf
    .prepare("UPDATE pairs SET film=? WHERE id=?")
    .run(Buffer.alloc(record.length), id);
  shelf.close();
  expect(() => readPair(db.root, id)).toThrow();
  removePair(db.root, id);
  removePair(db.root, id);
  expect(listPairs(db.root)).toEqual([]);
  expect(readPair(db.root, id)).toBeUndefined();
  b.mark();
  expect((await run(request)).ok).toBe(false);
  expect(choices()).not.toEqual(request);
  const again = choices();
  const receiptFor = async () => {
    const preview = await run(again);
    expect(preview.status).toBe(200);
    return {
      ...again,
      prepared: preview.headers.get("X-Heirloom-Review"),
      keep: preview.headers.get("X-Heirloom-Pair"),
    };
  };
  const retry = await receiptFor();
  const duplicateReceipt = await receiptFor();
  const keptId = (await (await run(retry)).json()).id;
  expect(keptId).not.toBe(id);
  expect((await (await run(duplicateReceipt)).json()).id).toBe(keptId);
  let arrive!: () => void, release!: () => void;
  const arrived = new Promise<void>((r) => (arrive = r));
  const allow = new Promise<void>((r) => (release = r));
  const paused = vi
    .spyOn(space, "enoughSpace")
    .mockImplementationOnce(async () => {
      arrive();
      await allow;
    });
  try {
    const pending = run(retry);
    await arrived;
    // Another owner can remove the copy on a separate Studio process.
    execFileSync(process.execPath, [
      "--import",
      "tsx",
      "--input-type=module",
      "-e",
      'import { removePair } from "./src/server/media/private-pairs.ts"; removePair(process.argv[1], process.argv[2])',
      db.root,
      keptId,
    ]);
    expect(listPairs(db.root)).toEqual([]);
    release();
    expect((await pending).status).toBe(410);
    expect((await run(duplicateReceipt)).status).toBe(410);
    expect(listPairs(db.root)).toEqual([]);
    const fresh = await run(await receiptFor());
    expect(fresh.status).toBe(200);
    const nextId = (await fresh.json()).id;
    expect(nextId).not.toBe(keptId);
    removePair(db.root, nextId);
  } finally {
    release();
    paused.mockRestore();
  }
  const abort = new AbortController();
  abort.abort();
  expect((await twoRecordings(choices(), abort.signal)).ok).toBe(false);
  expect(db.projects()).toEqual(old);
});
