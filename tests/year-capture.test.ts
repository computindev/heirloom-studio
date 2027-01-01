import { expect, test, vi, beforeAll, afterAll } from "vitest";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  existsSync,
  rmSync,
  renameSync,
  chmodSync,
  symlinkSync,
  truncateSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createHash } from "node:crypto";
import { cameraDays, fitsNote, type CameraPhoto } from "../src/one-day";
import { cameraJpeg } from "./year-capture-fixture";

const dir = mkdtempSync(join(tmpdir(), "year-capture-"));
const originals = join(dir, "inputs", "test");
beforeAll(() => {
  mkdirSync(originals, { recursive: true });
  vi.stubEnv("IMPORT_ROOT", join(dir, "inputs"));
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

test("solo la etiqueta EXIF de captura en su directorio admite una fecha civil válida", async () => {
  const { jpegOriginalDate: read } =
    await import("../src/server/functions/year-capture.server");
  for (const little of [true, false]) {
    const jpg = cameraJpeg("2000:02:29 23:59:59", 0x9003, undefined, little);
    expect(read(jpg)).toEqual({ year: 2000, month: 2, day: 29 });
    for (let n = 0; n < jpg.length - 2; n++)
      expect(read(jpg.subarray(0, n))).toBeNull();
  }
  for (const invalid of [
    "1900:02:29 14:35:50",
    "2020:02:30 12:00:00",
    "0000:00:00 00:00:00",
    "2000:05:12 24:00:00",
    "2000:05:12 00:60:00",
    "2000:05:12 00:00:60",
    "2000-05-12 00:00:00",
    "    :  :     :  :  ",
  ]) {
    expect(read(cameraJpeg(invalid))).toBeNull();
  }
  const timestamp = "2004:08:17 02:59:59";
  for (const otherTag of [0x0132, 0x9004, 0xa434])
    expect(read(cameraJpeg(timestamp, otherTag))).toBeNull();
  const malformed = cameraJpeg(timestamp);
  malformed.writeUInt32LE(0xffffffff, 12 + 36);
  expect(read(malformed)).toBeNull();
  const thumbnail = cameraJpeg(timestamp);
  thumbnail.writeUInt16LE(0, 12 + 8);
  thumbnail.writeUInt32LE(26, 12 + 10);
  expect(read(thumbnail)).toBeNull();
  expect(read(Buffer.from([0xff, 0xd8, 0xff, 0xd9]))).toBeNull();
});

test("la consulta usa el contenido exacto del proyecto y nunca publica ni guarda los resultados", async () => {
  const db = await import("../src/server/jobs/db");
  const years = await import("../src/server/functions/years.server");
  const { invoke } = await import("../src/server/agent/headless");
  const hash = (b: Buffer) => createHash("sha256").update(b).digest("hex");
  const bytes = cameraJpeg("1972:03:09 13:57:04");
  const other = cameraJpeg("1984:09:05 14:18:54");
  const unstamped = cameraJpeg("1999:12:31 23:59:59", 0x9004);
  writeFileSync(join(originals, "arbitrary.jpeg"), bytes);
  writeFileSync(join(originals, "1984-09-05.jpg"), unstamped);
  writeFileSync(join(originals, "foreign.jpg"), other);
  const external = cameraJpeg("1960:09:05 14:18:54");
  writeFileSync(join(dir, "elsewhere.jpg"), external);
  symlinkSync(join(dir, "elsewhere.jpg"), join(originals, "link.jpg"));
  const { projectId } = db.command({
    action: "create",
    name: "Synthetic",
    commandId: "create",
    folderId: db.sources().folders[0].id,
    musicId: "walzer-tender",
    targetFrames: 90,
  });
  const p = db.claim(projectId)!;
  const clip = (b: Buffer, i: number) => ({
    clipId: "clip" + i,
    sourceHash: hash(b),
    photo: true,
    frames: 90,
    hasAudio: false,
    proxyId: "proxy" + i + ".mp4",
    keyframeIds: ["1", "2", "3"],
    description: "Prueba",
    transcript: null,
    voice: null,
    laughter: null,
    emotionScore: null,
    visualQuality: null,
  });
  p.catalog = {
    version: 1,
    projectId,
    fps: 30,
    targetFrames: 90,
    clips: [clip(bytes, 0), clip(unstamped, 1), clip(external, 2)],
  };
  expect(db.update(p, "succeeded")).toBe(true);
  const observe = async () => ({
    project: db.get(projectId),
    manifest: readFileSync(join(db.folder(p), "manifest.json"), "utf8"),
    catalog: await invoke(
      "catalog",
      { projectId },
      { write: true, allowExternal: false, labels: true, transcripts: true },
    ),
    notebook: years.getYearNotes(projectId),
  });
  const before = await observe();
  expect(before.catalog.ok).toBe(true);
  const result = {
    status: "scanned",
    candidates: [{ sourceHash: hash(bytes), year: 1972, month: 3, day: 9 }],
    limited: false,
    next: undefined,
    checked: 3,
  };
  const scan = () => years.captureDatesForProject(projectId);
  expect(await scan()).toEqual(result);
  renameSync(join(originals, "arbitrary.jpeg"), join(originals, "1911.jpg"));
  expect(await scan()).toEqual(result);
  expect(await observe()).toEqual(before);
  expect(existsSync(join(db.root, "private-years.sqlite"))).toBe(false);
  const entry = {
    ...result.candidates[0],
    event: "Confirmado",
    evidence: "Álbum anotado",
  };
  years.editYears({
    projectId,
    expectedRevision: 0,
    action: { kind: "save", entry },
  });
  const noDates = { ...result, candidates: [] };
  expect(await scan()).toEqual(noDates);
  expect(years.getYearNotes(projectId).entries).toEqual([entry]);
  const range = {
    sourceHash: entry.sourceHash,
    year: { from: 1971, to: 1973 },
    event: entry.event,
    evidence: "Catálogo, fecha probable",
  };
  years.editYears({
    projectId,
    expectedRevision: 1,
    action: { kind: "save", entry: range },
  });
  expect(await scan()).toEqual(noDates);
  expect(await years.captureForDay(projectId)).toMatchObject({
    status: "scanned",
    candidates: [],
  });
  expect(years.getYearNotes(projectId).entries).toEqual([range]);
  years.editYears({
    projectId,
    expectedRevision: 2,
    action: { kind: "remove", sourceHash: entry.sourceHash },
  });
  writeFileSync(join(originals, "1911.jpg"), other);
  expect(await scan()).toEqual(noDates);
  writeFileSync(join(originals, "large.jpg"), "");
  truncateSync(join(originals, "large.jpg"), 65 * 1024 * 1024);
  expect(await scan()).toEqual({ ...noDates, limited: true, checked: 4 });
  renameSync(originals, originals + "-moved");
  expect(await scan()).toEqual({ status: "unavailable" });
  renameSync(originals + "-moved", originals);
  writeFileSync(join(originals, "1911.jpg"), bytes);
  rmSync(join(originals, "large.jpg"));
  expect(await scan()).toEqual(result);
  if (process.getuid?.()) {
    chmodSync(originals, 0o300);
    try {
      expect(await scan()).toEqual({ status: "unavailable" });
    } finally {
      chmodSync(originals, 0o700);
    }
  }

  const { folderId } = p;
  function recovered(included: boolean) {
    const id = db.command({
      action: "create",
      name: "Synthetic restored project",
      commandId: "restored-" + included,
      folderId,
      musicId: "walzer-tender",
      targetFrames: 90,
    }).projectId;
    const restored = db.claim(id)!;
    restored.catalog = { ...p.catalog!, projectId: id };
    restored.archive = {
      originals: included,
      originalHashes: included ? [hash(bytes), hash(unstamped)] : undefined,
      films: [],
      captionFilms: [],
    };
    expect(db.update(restored, "succeeded")).toBe(true);
    return id;
  }
  const withOriginals = recovered(true);
  const withoutOriginals = recovered(false);
  expect(await years.captureDatesForProject(withOriginals)).toEqual(result);
  expect(await years.captureDatesForProject(withoutOriginals)).toEqual({
    status: "not-included",
  });
  renameSync(originals, originals + "-moved");
  expect(await years.captureDatesForProject(withOriginals)).toEqual({
    status: "unavailable",
  });
  expect(await years.captureDatesForProject(withoutOriginals)).toEqual({
    status: "not-included",
  });
  renameSync(originals + "-moved", originals);
  for (let i = 0; i < 230; i++)
    writeFileSync(join(originals, "000-" + i + ".jpg"), Buffer.alloc(0));
  const page = await scan();
  expect(page.status).toBe("scanned");
  if (page.status !== "scanned" || !page.next) throw Error("Falta otro lote");
  expect(
    await years.captureDatesForProject({
      projectId: withOriginals,
      after: page.next,
    }),
  ).toEqual({ status: "changed" });
  const firstDay = await years.captureForDay(projectId);
  if (firstDay.status !== "scanned" || !firstDay.next)
    throw Error("Falta el segundo lote del día");
  for (const { sourceHash } of p.catalog.clips) {
    years.editYears({
      projectId,
      expectedRevision: years.getYearNotes(projectId).revision,
      action: { kind: "save", entry: { ...range, sourceHash } },
    });
  }
  expect(
    await years.captureForDay({ projectId, after: firstDay.next }),
  ).toEqual({ status: "changed" });
  expect(await years.captureForDay(projectId)).toMatchObject({
    status: "scanned",
    candidates: [],
    checked: 0,
  });
});

test("continúa después de un lote sin fechas sin repetir los JPEG anteriores", async () => {
  const { reviewJpegDates } =
    await import("../src/server/functions/year-capture.server");
  const album = mkdtempSync(join(dir, "lotes-"));
  const undated = cameraJpeg("1980:03:19 10:00:00", 0x9004);
  const foreign = cameraJpeg("1995:03:19 10:00:00");
  const earlier = cameraJpeg("1981:03:19 10:00:00");
  const later = cameraJpeg("1999:03:19 10:00:00");
  const hash = (bytes: Buffer) =>
    createHash("sha256").update(bytes).digest("hex");
  const wanted = new Set([hash(earlier), hash(later)]);
  for (let i = 0; i < 230; i++) {
    // Distinct indexed JPEGs with no capture tag. Replace one original
    // with an unrelated dated JPEG and leave another original empty.
    const bytes = Buffer.concat([undated, Buffer.from(String(i))]);
    wanted.add(hash(bytes));
    writeFileSync(
      join(album, String(i).padStart(3, "0") + ".jpg"),
      i === 1 ? foreign : i === 2 ? Buffer.alloc(0) : bytes,
    );
  }
  writeFileSync(join(album, "230.jpg"), earlier);
  writeFileSync(join(album, "231.jpg"), later);
  const first = await reviewJpegDates(album, wanted, "test");
  expect(first.next).toBeDefined();
  expect(first.checked).toBe(230);
  expect(first.candidates).toEqual([]);
  await expect(
    reviewJpegDates(album, wanted, "another project", first.next),
  ).rejects.toThrow();
  // Replacing the bytes under an unchanged name cannot lend its date to
  // the indexed original. Keep advancing even when that candidate is empty.
  writeFileSync(join(album, "230.jpg"), Buffer.alloc(0));
  const changed = await reviewJpegDates(album, wanted, "test", first.next);
  expect(changed.candidates.map((date) => date.year)).toEqual([1999]);
  expect(changed.checked).toBe(232);
  writeFileSync(join(album, "230.jpg"), earlier);
  if (process.getuid?.()) {
    chmodSync(join(album, "230.jpg"), 0);
    try {
      const unreadable = await reviewJpegDates(
        album,
        wanted,
        "test",
        first.next,
      );
      expect(unreadable.candidates.map((date) => date.year)).toEqual([1999]);
      expect(unreadable.checked).toBe(232);
    } finally {
      chmodSync(join(album, "230.jpg"), 0o600);
    }
  }
  writeFileSync(join(album, "003b.jpg"), later);
  await expect(
    reviewJpegDates(album, wanted, "test", first.next),
  ).rejects.toThrow();
  rmSync(join(album, "003b.jpg"));
  const second = await reviewJpegDates(album, wanted, "test", first.next);
  expect(second.candidates.map((date) => date.year)).toEqual([1981, 1999]);
  expect(second.next).toBeUndefined();
});

test("retoma el primer archivo que no cupo en el presupuesto de bytes", async () => {
  const { reviewJpegDates } =
    await import("../src/server/functions/year-capture.server");
  const album = mkdtempSync(join(dir, "presupuesto-"));
  for (let i = 0; i < 8; i++) {
    const file = join(album, i + ".jpg");
    writeFileSync(file, "");
    truncateSync(file, 64 * 1024 * 1024);
  }
  const bytes = cameraJpeg("2001:04:18 11:35:00");
  writeFileSync(join(album, "8.jpg"), bytes);
  const wanted = new Set([createHash("sha256").update(bytes).digest("hex")]);
  const first = await reviewJpegDates(album, wanted, "test");
  expect(first.checked).toBe(8);
  expect(first.candidates).toEqual([]);
  expect(first.next).toBeDefined();
  const second = await reviewJpegDates(album, wanted, "test", first.next);
  expect(second.checked).toBe(9);
  expect(second.next).toBeUndefined();
  expect(second.candidates.map((candidate) => candidate.year)).toEqual([2001]);
});

const photo = (
  sourceHash: string,
  day: number,
  clock: string,
  position: number,
): CameraPhoto => ({
  sourceHash,
  year: 1998,
  month: 10,
  day,
  clock,
  position,
});

test("two camera days stay distinct across shuffled catalogs and tied clocks", () => {
  const photos = [
    photo("e", 9, "15:40:00", 0),
    photo("c", 8, "16:12:02", 1),
    photo("d", 9, "15:25:00", 2),
    photo("a", 8, "16:12:02", 3),
    photo("z", 8, "16:00:00", 4),
    photo("single", 6, "10:00:00", 5),
  ];
  for (const input of [
    photos,
    [...photos].reverse(),
    [...photos.slice(3), ...photos.slice(0, 3)],
  ]) {
    expect(
      cameraDays(input).map((g) => [g.day, g.photos.map((x) => x.sourceHash)]),
    ).toEqual([
      ["1998-10-08", ["z", "a", "c"]],
      ["1998-10-09", ["d", "e"]],
    ]);
  }
});

test("camera dates respect corrections, uncertainty and exclusion in an existing note", () => {
  const original = photo("a", 8, "12:01:03", 0);
  const note = {
    sourceHash: "a",
    year: 1998,
    month: 10,
    day: 8,
    event: "Private",
    evidence: "Private",
  };
  expect(fitsNote(original, undefined)).toBe(true);
  expect(fitsNote(original, note)).toBe(true);
  for (const correction of [
    { day: 7 },
    { year: 1999 },
    { month: 11 },
    { exclude: true },
    { approximate: true },
  ])
    expect(fitsNote(original, { ...note, ...correction })).toBe(false);
});

test("a likely range cannot confirm a camera day even at its bounds", () => {
  const note = {
    sourceHash: "archivo",
    year: { from: 1925, to: 1927 },
    subject: "Baile",
    evidence: "Catálogo",
  };
  for (const year of [1925, 1926, 1927, 2020])
    expect(
      fitsNote({ ...photo(note.sourceHash, 8, "12:00:00", 0), year }, note),
    ).toBe(false);
});

test("la aprobación comprueba cada huella y vuelve a comprobar el original al guardar", async () => {
  const { reviewJpegDates, verifyDayPhotos } =
    await import("../src/server/functions/year-capture.server");
  const originals = mkdtempSync(join(dir, "dia-"));
  const early = cameraJpeg("2004:04:09 11:08:45");
  const late = cameraJpeg("2004:04:09 14:58:07");
  const other = cameraJpeg("2004:04:10 11:08:45");
  const photos = [late, other, early];
  const hashes = photos.map((b) =>
    createHash("sha256").update(b).digest("hex"),
  );
  photos.forEach((b, i) => writeFileSync(join(originals, i + ".jpg"), b));
  const page = await reviewJpegDates(originals, new Set(hashes), "day");
  const [group] = cameraDays(page.candidates);
  const verified = await verifyDayPhotos(originals, group.photos);
  expect(verified.photos.map((c) => [c.position, c.clock])).toEqual([
    [2, "11:08:45"],
    [0, "14:58:07"],
  ]);
  expect(verified.recheck).not.toThrow();
  await expect(
    verifyDayPhotos(originals, [{ sourceHash: hashes[2], position: 1 }]),
  ).rejects.toThrow();
  writeFileSync(join(originals, "2.jpg"), other);
  expect(verified.recheck).toThrow();
  await expect(verifyDayPhotos(originals, group.photos)).rejects.toThrow();
});
