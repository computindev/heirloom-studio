import { beforeAll, afterAll, expect, test, vi } from "vitest";
import {
  appendFileSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { canUseOriginalAudio, reading } from "../src/dialogue";
import { hash } from "../src/server/editorial/bounds";
import { exportProject } from "../src/server/archive/export";
import { verifyProject } from "../src/server/archive/restore";
import { enoughSpace, newDirectory, sha256 } from "../src/server/archive/files";
import {
  captureRevision,
  filmPath,
  readManifest,
  recovered,
} from "../src/server/archive/format";
import { answerChoices, keepShot, momentAt } from "../src/kept-moment";
import { Catalog } from "../src/schemas/contracts";
import { Schema } from "effect";
import type { Project } from "../src/schemas/commands";

const tmp = mkdtempSync(join(tmpdir(), "heirloom-portability-"));
const work = join(tmp, "source", "workspace");
const inputs = join(tmp, "source", "imports");
const album = join(inputs, "Nombres privados");
const bundle = join(tmp, "archive");
const privateLine = "Una línea de prueba";
const opts = { work, inputs, transcripts: true, originals: true };
let id: string;
let approved: Project;
function ff(args: string[]) {
  execFileSync("ffmpeg", [
    "-nostdin",
    "-v",
    "error",
    "-xerror",
    "-filter_threads",
    "1",
    "-filter_complex_threads",
    "1",
    ...args,
  ]);
}
function read(dir: string) {
  return readManifest(
    JSON.parse(readFileSync(join(dir, "project.json"), "utf8")),
  );
}
function cli(...args: string[]) {
  return spawnSync(
    process.execPath,
    ["--import", "tsx", "scripts/archive.ts", ...args],
    { encoding: "utf8", timeout: 60000 },
  );
}
beforeAll(async () => {
  vi.stubEnv("WORKSPACE_ROOT", work);
  vi.stubEnv("IMPORT_ROOT", inputs);
  vi.stubEnv("MEDIA_CONCURRENCY", "1");
  vi.stubEnv("RENDER_ENGINE", "ffmpeg");
  vi.stubEnv("HS_TEST_ENV", "1");
  vi.stubGlobal("fetch", () => {
    throw Error("Conexión externa inesperada.");
  });
  mkdirSync(album, { recursive: true });
  ff([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=192x108:rate=30:duration=2.5",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=2.5",
    "-threads",
    "1",
    join(album, "A-privado.mp4"),
  ]);
  ff([
    "-f",
    "lavfi",
    "-i",
    "color=c=teal:size=192x108",
    "-frames:v",
    "1",
    "-threads",
    "1",
    join(album, "B-privado.png"),
  ]);
  ff([
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=300:duration=5",
    "-ac",
    "2",
    join(inputs, "Tono privado.wav"),
  ]);
  const db = await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  id = db.command({
    action: "create",
    commandId: "base",
    name: "Álbum controlado",
    folderId: hash("Nombres privados"),
    musicId: hash("Tono privado.wav"),
    targetFrames: 60,
    photos: true,
  }).projectId;
  await processJob(db.claim(id)!);
  const first = db.get(id);
  expect(first.run.status, first.run.error).toBe("succeeded");
  const audio = first.catalog!.clips.find((c) => c.hasAudio)!;
  const cut = first.edl!.acts.flat().find((c) => c.clipId === audio.clipId)!;
  // Controlled transcript metadata on the synthetic calibration tone. No
  // transcription service or personal voice is used by this recovery test.
  first.catalog = Schema.decodeUnknownSync(Catalog)({
    ...first.catalog,
    clips: first.catalog!.clips.map((c) =>
      c === audio
        ? {
            ...c,
            description: privateLine + " se oye al fondo",
            voice: [],
            transcript: [
              {
                inFrame: cut.inFrame + 2,
                outFrame: cut.inFrame + 9,
                text: privateLine,
              },
            ],
          }
        : c,
    ),
  });
  first.edl = { ...first.edl!, catalogHash: hash(first.catalog) };
  first.speechLanguage = "en";
  first.fromGooglePhotos = true;
  first.consent = true;
  first.limitedUse = true;
  first.excluded = ["/PRIVATE-PATH/skipped.mp4"];
  first.usage = [
    {
      stage: "vision",
      model: "PRIVATE-PROVIDER-LOG",
      input: 1,
      output: 2,
      cost: null,
    },
  ];
  const sql = new DatabaseSync(join(work, "jobs.sqlite"));
  sql
    .prepare("UPDATE projects SET data=? WHERE id=?")
    .run(JSON.stringify(first), id);
  sql
    .prepare("UPDATE revisions SET data=? WHERE project=? AND rev=1")
    .run(JSON.stringify(first), id);
  sql.close();
  db.command({
    action: "edit",
    commandId: "voz",
    projectId: id,
    expectedRevision: 1,
    cutId: cut.cutId,
    change: { op: "audio", keep: true },
  });
  await processJob(db.claim(id)!);
  approved = db.get(id);
  expect(approved.run.status, approved.run.error).toBe("succeeded");
  expect(approved.output?.revision).toBe(2);
  db.command({
    action: "create",
    commandId: "unrelated",
    name: "UNRELATED-PROJECT",
    folderId: first.folderId,
    musicId: first.musicId,
    targetFrames: 45,
  });
  writeFileSync(
    join(db.artifact(approved, ""), "unrelated-secret.txt"),
    "PRIVATE-PROVIDER-LOG",
  );
  await exportProject(id, bundle, opts);
}, 120000);
afterAll(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  rmSync(tmp, { force: true, recursive: true });
});

test("only selected project media and opted-in transcripts, captions and originals travel", async () => {
  const manifest = read(bundle);
  expect(manifest.revisions.map((r) => r.edl.revision)).toEqual([1, 2]);
  expect(manifest.originals).toHaveLength(2);
  const json = readFileSync(join(bundle, "project.json"), "utf8");
  for (const hidden of [
    tmp,
    "PRIVATE-",
    "UNRELATED-PROJECT",
    "Tono privado",
    "A-privado",
    "B-privado",
    "consent",
    "limitedUse",
  ])
    expect(json).not.toContain(hidden);
  expect(json).toContain(privateLine);
  const last = manifest.revisions[1];
  expect(manifest.revisions.map((r) => r.speechLanguage)).toEqual([
    undefined,
    "en",
  ]);
  const film = join(bundle, filmPath(last.output));
  for (const ext of ["srt", "vtt"])
    expect(readFileSync(film.replace(/\.mp4$/, "." + ext), "utf8")).toContain(
      privateLine,
    );
  expect(await sha256(film)).toBe(approved.output!.receipt!.final.sha256);
  expect(readdirSync(join(bundle, "media"))).not.toContain(
    "unrelated-secret.txt",
  );
  expect((await verifyProject(bundle)).revisions).toBe(2);
  const compact = join(tmp, "compact");
  const exported = cli("export", id, compact);
  expect(exported.status, exported.stderr).toBe(0);
  expect(cli("verify", compact).status).toBe(0);
  expect(read(compact).originals).toBeNull();
  expect(readFileSync(join(compact, "project.json"), "utf8")).not.toContain(
    privateLine,
  );
  expect(
    readdirSync(join(compact, "films")).every((n) => n.endsWith(".mp4")),
  ).toBe(true);
  const latest = read(compact).revisions.at(-1)!;
  expect(latest).not.toHaveProperty("speechLanguage");
  const mic = latest.catalog.clips.find((c) => c.hasAudio)!;
  const cut = latest.edl.acts.flat().find((c) => c.clipId === mic.clipId)!;
  expect(mic.transcript).toBeNull();
  expect(mic.reservedVoice?.length).toBe(1);
  expect(reading(mic, cut)?.tone).toBe("delicate");
  expect(canUseOriginalAudio(mic, cut)).toBe(false);
  const { ambientEdge } = await import("../src/server/render/ffmpeg");
  expect(ambientEdge(cut, mic)).toBe(false);
  expect(ambientEdge(cut, { ...mic, reservedVoice: [] })).toBe(true);
  const protectedPath = join(tmp, "occupied");
  mkdirSync(protectedPath);
  writeFileSync(join(protectedPath, "keep"), "untouched");
  expect(cli("restore", compact, protectedPath).status).toBe(1);
  expect(readFileSync(join(protectedPath, "keep"), "utf8")).toBe("untouched");
  await expect(exportProject(id, compact, opts)).rejects.toThrow();
  // Verification is read-only; independent checksum tools need no application.
  const checksum =
    process.platform === "darwin"
      ? ["shasum", "-a", "256", "-c", "SHA256SUMS"]
      : ["sha256sum", "-c", "SHA256SUMS"];
  execFileSync(checksum[0], checksum.slice(1), { cwd: bundle, stdio: "pipe" });
});

test("archive language accepts only supported tags attached to captioned revisions", () => {
  const manifest = read(bundle);
  const [silent, captioned] = manifest.revisions;
  expect(() =>
    readManifest({
      ...manifest,
      revisions: [silent, { ...captioned, speechLanguage: "fr" }],
    }),
  ).toThrow("El índice de la copia contiene datos no válidos.");
  expect(() =>
    readManifest({
      ...manifest,
      revisions: [{ ...silent, speechLanguage: "es" }, captioned],
    }),
  ).toThrow("La referencia de los subtítulos no es válida.");
  expect(() =>
    readManifest({ ...manifest, includeTranscripts: false }),
  ).toThrow();
});

test("redaction preserves protection without carrying the words or accepting a different source", () => {
  const legacy = read(bundle);
  const edl = approved.edl!;
  const mark = keepShot(
    edl.acts.flat().find((c) => c.keepOriginalAudio)!,
    approved.catalog!,
  );
  expect(legacy.revisions[0].edl.keptMoment).toBeUndefined();
  const revision = captureRevision(
    { ...approved, edl: { ...edl, keptMoment: mark } },
    new Set(),
  );
  expect(revision.edl.catalogHash).not.toBe(edl.catalogHash);
  const copy = readManifest({
    ...legacy,
    includeTranscripts: false,
    captionRevisions: [],
    revisions: [revision],
  });
  expect(JSON.stringify(copy)).not.toContain(privateLine);
  expect(recovered(copy, copy.revisions[0]).edl?.keptMoment).toEqual(mark);
  for (const keptMoment of [
    { ...mark, sourceHash: "a".repeat(64) },
    { ...mark, inFrame: mark.inFrame + 1 },
    { ...mark, quote: privateLine },
  ])
    expect(() =>
      readManifest({
        ...copy,
        revisions: [{ ...revision, edl: { ...revision.edl, keptMoment } }],
      }),
    ).toThrow();
});

test("a protected answer survives a word-free archive and still requires its original audible range", () => {
  const edl = approved.edl!;
  const cuts = edl.acts.flat();
  const at = cuts.findIndex((cut) => cut.keepOriginalAudio);
  const source = approved.catalog!.clips.find(
    (clip) => clip.clipId === cuts[at].clipId,
  )!;
  const [mark] = answerChoices(cuts, at, source);
  expect(mark.answer).toBeDefined();
  const revision = captureRevision(
    { ...approved, edl: { ...edl, keptMoment: mark } },
    new Set(),
  );
  const copy = readManifest({
    ...read(bundle),
    includeTranscripts: false,
    captionRevisions: [],
    revisions: [revision],
  });
  expect(JSON.stringify(copy)).not.toContain(privateLine);
  const restored = recovered(copy, copy.revisions[0]);
  expect(restored.edl?.keptMoment).toEqual(mark);
  expect(momentAt(restored.edl!.acts.flat(), mark)).toBe(at);
  expect(() =>
    readManifest({
      ...copy,
      revisions: [
        {
          ...revision,
          edl: {
            ...revision.edl,
            keptMoment: {
              ...mark,
              answer: { ...mark.answer!, outFrame: mark.answer!.outFrame - 1 },
            },
          },
        },
      ],
    }),
  ).toThrow();
});

test.each([
  "project.json",
  "SHA256SUMS",
  "RECUPERAR.txt",
  "caption",
  "film",
  "original",
  "linked media directory",
  "EN-PROCESO.txt",
])("project verification rejects a late change to %s", async (changed) => {
  const dir = mkdtempSync(join(tmp, "verify-changing-"));
  try {
    cpSync(bundle, dir, { recursive: true });
    const m = read(dir);
    const film = filmPath(m.revisions.at(-1)!.output);
    const names: Record<string, string> = {
      caption: film.replace(/\.mp4$/, ".vtt"),
      film,
      original: "originals/" + m.originals![0],
    };
    const path = join(dir, names[changed] ?? changed);
    const timestamp = new Date("2000-01-01T00:00:00Z");
    if (changed === "film") utimesSync(path, timestamp, timestamp);
    if (changed === "caption") expect(existsSync(path)).toBe(true);
    let edited = false;
    await expect(
      verifyProject(dir, (_, completed, total) => {
        // The last item is the second original. Every target has been read.
        if (completed !== total - 1) return;
        if (changed === "linked media directory") {
          const media = join(dir, "media");
          renameSync(media, media + "-moved");
          symlinkSync(media + "-moved", media, "dir");
        } else if (changed === "SHA256SUMS") {
          cpSync(path, path + ".new", { preserveTimestamps: true });
          renameSync(path + ".new", path);
        } else if (changed === "film") {
          const bytes = readFileSync(path);
          bytes[0] ^= 1;
          writeFileSync(path, bytes);
          utimesSync(path, timestamp, timestamp);
        } else {
          appendFileSync(path, "\n");
        }
        edited = true;
      }),
    ).rejects.toThrow();
    expect(edited).toBe(true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("project verification follows the selected folder through completion", async () => {
  const selected = join(tmp, "selected-folder");
  symlinkSync(bundle, selected, "dir");
  expect(await verifyProject(selected)).toMatchObject({ revisions: 2 });
  let redirected = false;
  await expect(
    verifyProject(selected, (_, completed, total) => {
      if (completed !== total - 1) return;
      rmSync(selected);
      symlinkSync(tmp, selected, "dir");
      redirected = true;
    }),
  ).rejects.toThrow();
  expect(redirected).toBe(true);
});

test("a missing photo index or poster keeps verified media, legacy caches gain no receipts", async () => {
  const db = await import("../src/server/jobs/db");
  const { MediaProbeLive } = await import("../src/server/media/ingest");
  const { Effect } = await import("effect");
  const { MediaProbe } = await import("../src/server/effect/services");
  const c = approved.catalog!.clips.find((c) => c.photo)!;
  const index = db.artifact(approved, c.clipId + "-5.json");
  const still = db.artifact(approved, c.clipId + "-still.mkv");
  const poster = db.artifact(approved, c.keyframeIds[0]);
  const stamp = await sha256(still),
    picture = await sha256(poster);
  const temp = join(tmp, "rebuild");
  mkdirSync(temp);
  const ingest = (p: Project) =>
    Effect.runPromise(
      Effect.gen(function* () {
        return yield* (yield* MediaProbe).ingest("B-privado.png");
      }).pipe(Effect.provide(MediaProbeLive(p, album, temp))),
    );
  const saved = [index, still, poster].map(
    (p) => [p, readFileSync(p)] as const,
  );
  try {
    for (const path of [index, poster, still]) {
      rmSync(path);
      expect((await ingest(approved)).editingDigest).toBe(
        approved.editingDigests![c.clipId],
      );
      expect(await sha256(still)).toBe(stamp);
      expect(await sha256(poster)).toBe(picture);
    }
    writeFileSync(poster, "");
    await expect(ingest(approved)).rejects.toMatchObject({
      _tag: "StorageError",
      reason: expect.stringContaining("huella"),
    });
    const cache = JSON.parse(readFileSync(index, "utf8"));
    delete cache.editingDigest;
    writeFileSync(index, JSON.stringify(cache));
    writeFileSync(poster, saved[2][1]);
    const legacy = { ...approved };
    delete legacy.editingDigests;
    expect((await ingest(legacy)).editingDigest).toBeUndefined();
    expect(JSON.parse(readFileSync(index, "utf8"))).not.toHaveProperty(
      "editingDigest",
    );
  } finally {
    for (const [path, bytes] of saved) writeFileSync(path, bytes);
  }
}, 60000);

test("a replacement recording of the same length cannot become a new backup, even after recovery", async () => {
  const restored = join(tmp, "restored-swap");
  const recovery = cli("restore", bundle, restored);
  expect(recovery.status, recovery.stderr).toBe(0);
  const sound = approved.catalog!.clips.find((c) => c.hasAudio)!;
  const photo = approved.catalog!.clips.find((c) => c.photo)!;
  const swaps = [
    [
      sound.clipId + ".wav",
      [
        "-f",
        "lavfi",
        "-i",
        "sine=frequency=734:duration=2.5:sample_rate=48000",
        "-ac",
        "2",
      ],
    ],
    [
      photo.clipId + "-still.mkv",
      [
        "-f",
        "lavfi",
        "-i",
        "color=red:s=1920x1080",
        "-frames:v",
        "1",
        "-c:v",
        "ffv1",
      ],
    ],
    [
      photo.keyframeIds[0],
      ["-f", "lavfi", "-i", "color=red:s=960x540", "-frames:v", "1"],
    ],
  ] as const;
  for (const scope of [join(tmp, "source"), restored]) {
    const work = join(scope, "workspace"),
      inputs = join(scope, "imports");
    const dest = join(tmp, "swapped");
    const copy = () =>
      exportProject(id, dest, {
        work,
        inputs,
        transcripts: false,
        originals: false,
      });
    for (const [name, args] of swaps) {
      const path = join(work, id, "artifacts", name);
      renameSync(path, path + ".saved");
      try {
        ff([...args, "-threads", "1", path]);
        await expect(copy()).rejects.toThrow(/huella/);
        expect(existsSync(dest)).toBe(false);
      } finally {
        renameSync(path + ".saved", path);
      }
    }
    await copy();
    expect((await verifyProject(dest)).revisions).toBe(2);
    expect(await sha256(join(dest, filmPath(approved.output!)))).toBe(
      approved.output!.receipt!.final.sha256,
    );
    rmSync(dest, { recursive: true });
  }
}, 90000);

test("changed bytes, missing masters, incomplete indexes and insufficient space fail before installation", async () => {
  const broken = join(tmp, "broken");
  cpSync(bundle, broken, { recursive: true });
  const media = join(broken, "media");
  const key = readdirSync(media).find((n) => n.endsWith("-still.mkv"))!;
  const original = readFileSync(join(media, key));
  writeFileSync(
    join(media, key),
    Buffer.concat([original, Buffer.from("changed")]),
  );
  await expect(verifyProject(broken)).rejects.toThrow(/huella/);
  const dest = join(tmp, "incomplete");
  expect(cli("restore", broken, dest).status).toBe(1);
  expect(existsSync(dest)).toBe(false);
  rmSync(join(media, key));
  await expect(verifyProject(broken)).rejects.toThrow();
  const list = readFileSync(join(broken, "SHA256SUMS"), "utf8");
  writeFileSync(
    join(broken, "SHA256SUMS"),
    list
      .split("\n")
      .filter((l) => !l.includes(key))
      .join("\n"),
  );
  await expect(verifyProject(broken)).rejects.toThrow(/todos/);
  writeFileSync(join(broken, "SHA256SUMS"), list);
  symlinkSync(join(bundle, "media", key), join(media, key));
  await expect(verifyProject(broken)).rejects.toThrow(/enlaces/);
  await expect(enoughSpace(tmp, Number.MAX_SAFE_INTEGER)).rejects.toThrow(
    /espacio/,
  );
  const badMaster = join(
    work,
    id,
    "artifacts",
    approved.catalog!.clips.find((c) => !c.photo)!.clipId + ".mov",
  );
  renameSync(badMaster, badMaster + ".saved");
  try {
    ff([
      "-f",
      "lavfi",
      "-i",
      "color=c=red:s=1920x1080:r=30:d=0.1",
      "-threads",
      "1",
      badMaster,
    ]);
    const dest = join(tmp, "short-master");
    await expect(exportProject(id, dest, opts)).rejects.toThrow(/fotogramas/);
    expect(existsSync(dest)).toBe(false);
  } finally {
    renameSync(badMaster + ".saved", badMaster);
  }
  const valid = readFileSync(badMaster);
  const corrupt = Buffer.from(valid);
  // Preserve the MP4/MOV header, index and duration. Break the compressed stream.
  const start = valid.indexOf(Buffer.from("mdat")) + 4;
  const end = valid.indexOf(Buffer.from("moov"), start);
  expect(start).toBeGreaterThan(3);
  corrupt.fill(
    0,
    start + 16,
    end > start ? end - 4 : Math.floor((valid.length + start) / 2),
  );
  writeFileSync(badMaster, corrupt);
  try {
    const { probe } = await import("../src/server/media/process");
    expect(Number((await probe(badMaster)).video?.nb_frames)).toBe(
      approved.catalog!.clips.find((c) => !c.photo)!.frames,
    );
    const dest = join(tmp, "corrupt-master");
    await expect(exportProject(id, dest, opts)).rejects.toThrow();
    expect(existsSync(dest)).toBe(false);
  } finally {
    writeFileSync(badMaster, valid);
  }
  const busy = join(tmp, "destination-in-use");
  await expect(
    newDirectory(busy, async (stage) => {
      writeFileSync(join(stage, "private-work"), "pending");
      writeFileSync(join(busy, "keep"), "concurrent user file");
      return 1;
    }),
  ).rejects.toThrow();
  expect(readdirSync(busy)).toEqual(["keep"]);
  expect(readFileSync(join(busy, "keep"), "utf8")).toBe("concurrent user file");
  const originalSource = join(album, "A-privado.mp4");
  renameSync(originalSource, originalSource + ".saved");
  try {
    const dest = join(tmp, "missing-original");
    await expect(exportProject(id, dest, opts)).rejects.toThrow(/originales/);
    expect(existsSync(dest)).toBe(false);
  } finally {
    renameSync(originalSource + ".saved", originalSource);
  }
});

test("recover without source library, decode both revisions, use history, edit and export a third independent MP4", async () => {
  const clean = join(tmp, "offline");
  // The archive is the only surviving input throughout restore and re-export.
  renameSync(join(tmp, "source"), join(tmp, "detached-source"));
  try {
    const altRoot = join(tmp, "finder-parent");
    symlinkSync(tmp, altRoot, "dir");
    const result = cli("restore", bundle, join(altRoot, "offline"));
    expect(result.status, result.stderr).toBe(0);
    vi.stubEnv("WORKSPACE_ROOT", join(altRoot, "offline", "workspace"));
    vi.stubEnv("IMPORT_ROOT", join(altRoot, "offline", "imports"));
    vi.resetModules();
    const db = await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    expect(db.projects().map((p) => p.id)).toEqual([id]);
    const local = db.get(id);
    expect(local).toMatchObject({
      mode: "manual",
      consent: false,
      limitedUse: false,
      fromGooglePhotos: true,
      revision: 2,
      speechLanguage: "en",
    });
    expect(local.edl!.acts).toEqual(approved.edl!.acts);
    expect(db.editVersions(id, 2).map((s) => s.revision)).toEqual([1]);
    const expected = new Map(
      read(bundle).originals!.map((n) => [n, n.split(".")[0]]),
    );
    for (const [name, sum] of expected)
      expect(await sha256(join(db.sourceDirectory(local), name))).toBe(sum);
    const music = db.sourceTrack(local.musicId)!;
    expect(await sha256(music)).toBe(local.grid!.musicHash.split(".")[0]);
    expect(statSync(music).ino).not.toBe(
      statSync(db.artifact(local, local.grid!.musicHash)).ino,
    );
    for (const r of read(bundle).revisions)
      ff(["-i", join(bundle, filmPath(r.output)), "-f", "null", "-"]);
    ff(["-i", db.mediaFile(local, local.output!.id)!, "-f", "null", "-"]);
    for (const ext of ["vtt", "srt"]) {
      const name = "r2-" + local.output!.id.replace(/\.mp4$/, "." + ext);
      const path = db.mediaFile(local, name)!;
      expect(readFileSync(path, "utf8")).toContain(privateLine);
      expect(path.startsWith(clean)).toBe(true);
      expect(db.mediaFile(local, name.replace("r2-", "r9-"))).toBeUndefined();
    }
    const recoveredSources = db.sourceDirectory(local);
    renameSync(recoveredSources, join(tmp, "detached-originals"));
    expect(() =>
      db.command({
        action: "ingest",
        projectId: id,
        commandId: "disconnected",
        expectedRevision: 2,
      }),
    ).toThrow();
    expect(db.get(id).edl).toEqual(local.edl);
    // Restore an approved edit via the same review/accept commands the app uses.
    db.command({
      action: "restoreVersion",
      commandId: "revisar",
      projectId: id,
      expectedRevision: 2,
      revision: 1,
    });
    const proposal = db.get(id);
    expect(proposal.proposalSource).toBe("history");
    db.command({
      action: "accept",
      commandId: "aceptar",
      projectId: id,
      expectedRevision: 2,
      proposalId: proposal.proposalId,
    });
    await processJob(db.claim(id)!);
    const changed = db.get(id);
    expect(changed.run.status, changed.run.error).toBe("succeeded");
    expect(changed.output).toMatchObject({
      revision: 3,
      receipt: { final: { passed: true, decoded: true, frames: 60 } },
    });
    ff([
      "-i",
      join(db.folder(changed), "output", "final.mp4"),
      "-f",
      "null",
      "-",
    ]);
    renameSync(join(tmp, "detached-originals"), recoveredSources);
    const next = join(tmp, "new-export");
    await exportProject(id, next, {
      work: db.root,
      inputs: db.imports,
      transcripts: true,
      originals: true,
    });
    expect((await verifyProject(next)).revisions).toBe(3);
    expect(changed.edl!.acts).toEqual(read(bundle).revisions[0].edl.acts);
    expect(changed.output!.receipt!.final.sha256).not.toBe(
      local.output!.receipt!.final.sha256,
    );
    // Optional retention is restricted to the synthetic proof and a new folder.
    if (process.env.HEIRLOOM_ARCHIVE_PROOF) {
      const proof = process.env.HEIRLOOM_ARCHIVE_PROOF;
      mkdirSync(proof, { mode: 0o700 });
      cpSync(bundle, join(proof, "approved"), {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
      cpSync(next, join(proof, "re-exported"), {
        recursive: true,
        errorOnExist: true,
        force: false,
      });
    }
  } finally {
    renameSync(join(tmp, "detached-source"), join(tmp, "source"));
    vi.stubEnv("WORKSPACE_ROOT", work);
    vi.stubEnv("IMPORT_ROOT", inputs);
  }
});

test("a compact recovery keeps speech timing and refuses re-import without losing the edit", async () => {
  const compact = join(tmp, "small-bundle");
  const clean = join(tmp, "small-recovered");
  await exportProject(id, compact, {
    ...opts,
    originals: false,
    transcripts: false,
  });
  const result = cli("restore", compact, clean);
  expect(result.status, result.stderr).toBe(0);
  vi.stubEnv("WORKSPACE_ROOT", join(clean, "workspace"));
  vi.stubEnv("IMPORT_ROOT", join(clean, "imports"));
  vi.resetModules();
  try {
    const db = await import("../src/server/jobs/db");
    const before = db.get(id);
    for (const action of ["ingest", "index"] as const) {
      expect(() =>
        db.command({
          action,
          commandId: action,
          projectId: id,
          expectedRevision: 2,
        }),
      ).toThrow();
      expect(db.get(id)).toEqual(before);
    }
    expect(db.editVersions(id, 2)).toHaveLength(1);
    expect(db.mediaFile(before, before.output!.id)).toBeTruthy();
    expect(before.catalog!.clips.some((c) => c.reservedVoice?.length)).toBe(
      true,
    );
    expect(JSON.stringify(before)).not.toContain(privateLine);
  } finally {
    vi.stubEnv("WORKSPACE_ROOT", work);
    vi.stubEnv("IMPORT_ROOT", inputs);
    vi.resetModules();
  }
});

test("same render plan and backend cannot replace approved bytes", async () => {
  vi.resetModules();
  const db = await import("../src/server/jobs/db");
  const { keepMovie } = await import("../src/server/render/cache");
  const { matchesMovie } = await import("../src/server/render/identity");
  const signal = new AbortController().signal;
  const key = hash("a plan with two possible encodings");
  const p = {
    ...approved,
    run: { ...approved.run, renderKey: key, backend: "cpu" },
  };
  const a = join(tmp, "encoding-a"),
    b = join(tmp, "encoding-b");
  writeFileSync(a, "original bytes");
  writeFileSync(b, "reencoded bytes");
  const old = hash([key, "cpu"]) + ".mp4";
  writeFileSync(db.artifact(p, old), "approved legacy bytes");
  const first = await keepMovie(p, a, signal);
  const second = await keepMovie(p, b, signal);
  expect(first).not.toBe(second);
  expect(await keepMovie(p, a, signal)).toBe(first);
  expect(matchesMovie(first, key, "cpu", await sha256(a))).toBe(true);
  expect(matchesMovie(first, key, "cpu", await sha256(b))).toBe(false);
  expect(matchesMovie(old, key, "cpu", await sha256(db.artifact(p, old)))).toBe(
    true,
  );
  expect(readFileSync(db.artifact(p, first), "utf8")).toBe("original bytes");
  expect(readFileSync(db.artifact(p, old), "utf8")).toBe(
    "approved legacy bytes",
  );
});

test("a seven revision copy keeps every film and its own captions offline", async () => {
  const many = join(tmp, "seven");
  const clean = join(tmp, "seven-recovered");
  cpSync(bundle, many, { recursive: true });
  const manifest = JSON.parse(readFileSync(join(many, "project.json"), "utf8"));
  const source = manifest.revisions.at(-1);
  const film = filmPath(source.output);
  // A second verified render of this edit has no independent caption files.
  const alternative = structuredClone(manifest.revisions[0].output);
  alternative.revision = 2;
  manifest.playbackHistory.push(alternative);
  cpSync(
    join(many, filmPath(manifest.revisions[0].output)),
    join(many, filmPath(alternative)),
  );
  for (let i = 3; i <= 7; i++) {
    const r = structuredClone(source);
    r.edl.revision = r.output.revision = i;
    if (i === 3) delete r.speechLanguage; // Legacy caption metadata.
    if (i === 4) r.speechLanguage = "es";
    manifest.revisions.push(r);
    manifest.captionRevisions.push(i);
    const target = filmPath(r.output);
    cpSync(join(many, film), join(many, target));
    for (const ext of ["vtt", "srt"]) {
      const src = join(many, film.replace(/\.mp4$/, "." + ext));
      const dest = join(many, target.replace(/\.mp4$/, "." + ext));
      writeFileSync(
        dest,
        readFileSync(src, "utf8").replace(privateLine, "Texto histórico " + i),
      );
    }
  }
  writeFileSync(join(many, "project.json"), JSON.stringify(manifest));
  const lines = readFileSync(join(many, "SHA256SUMS"), "utf8")
    .trim()
    .split("\n")
    .map((l) => l.split("  ")[1]);
  for (const n of readdirSync(join(many, "films"))) lines.push("films/" + n);
  const sums = await Promise.all(
    [...new Set(lines)].map(
      async (n) => (await sha256(join(many, n))) + "  " + n + "\n",
    ),
  );
  writeFileSync(join(many, "SHA256SUMS"), sums.join(""));
  expect(await verifyProject(many)).toMatchObject({ revisions: 7 });
  const result = cli("restore", many, clean);
  expect(result.status, result.stderr).toBe(0);
  renameSync(many, many + "-disconnected");
  vi.stubEnv("WORKSPACE_ROOT", join(clean, "workspace"));
  vi.stubEnv("IMPORT_ROOT", join(clean, "imports"));
  vi.resetModules();
  try {
    const db = await import("../src/server/jobs/db");
    const current = db.get(id);
    const { candidates, prepare } = await import("../src/tv/library");
    const { household } = await import("../src/tv/contract");
    const screen = randomUUID();
    const staging = join(tmp, "screen-staging");
    mkdirSync(staging);
    const list = candidates();
    for (const [revision, subtitles, language] of [
      [2, true, "en"],
      [3, true, undefined],
      [4, true, "es"],
      [7, false, undefined],
    ] as const) {
      const candidate = list.find(
        (c) => c.revision === revision && c.captionSha256,
      )!;
      const { captionSha256, ...selection } = candidate;
      const expires = Date.now() + 60_000;
      const publication = await prepare(
        staging,
        {
          ...selection,
          action: "publish",
          screen,
          chapters: [],
          cover: 0,
          subtitles,
          ...(subtitles ? { captionSha256 } : {}),
          days: 1,
        },
        expires,
        new AbortController().signal,
      );
      const decoded = Schema.decodeUnknownSync(household)({
        version: 1,
        screens: [
          {
            id: screen,
            digest: "0".repeat(64),
            name: "Local test screen",
            guest: false,
            expires,
            grants: [publication],
          },
        ],
      });
      const { film } = decoded.screens[0].grants[0];
      expect(film.subtitles).toBe(subtitles);
      if (language) expect(film.captionLanguage).toBe(language);
      else expect(film).not.toHaveProperty("captionLanguage");
    }
    expect(current.archive?.films.map((o) => o.revision)).toEqual([
      7, 6, 5, 4, 3, 2, 2, 1,
    ]);
    expect(
      db.mediaFile(current, "r2-" + alternative.id.replace(/\.mp4$/, ".vtt")),
    ).toBeUndefined();
    expect(db.mediaFile(current, manifest.revisions[0].output.id)).toBeTruthy();
    const { processJob } = await import("../src/server/effect/pipeline/run");
    db.command({
      projectId: id,
      action: "index",
      expectedRevision: 7,
      commandId: "refresh",
    });
    await processJob(db.claim(id)!);
    const refreshed = db.get(id);
    expect(refreshed.run.status, refreshed.run.error).toBe("succeeded");
    expect(refreshed.catalog).toEqual(current.catalog);
    expect(refreshed.edl).toEqual(current.edl);
    const savedAgain = join(tmp, "seven-repacked");
    await exportProject(id, savedAgain, {
      ...opts,
      work: db.root,
      inputs: db.imports,
    });
    expect((await verifyProject(savedAgain)).revisions).toBe(7);
    const inventory = (m: ReturnType<typeof read>) =>
      [
        ...new Set(
          [...m.revisions.map((r) => r.output), ...m.playbackHistory].map(
            (o) => filmPath(o) + " " + o.receipt.final.sha256,
          ),
        ),
      ].sort();
    expect(inventory(read(savedAgain))).toEqual(inventory(manifest));
    expect(read(savedAgain).revisions.map((r) => r.speechLanguage)).toEqual([
      undefined,
      "en",
      undefined,
      "es",
      "en",
      "en",
      "en",
    ]);
    expect(await sha256(join(savedAgain, filmPath(alternative)))).toBe(
      alternative.receipt.final.sha256,
    );
    const second = join(tmp, "seven-twice");
    const roundTrip = cli("restore", savedAgain, second);
    expect(roundTrip.status, roundTrip.stderr).toBe(0);
    const again = JSON.parse(
      readFileSync(join(second, "workspace", id, "manifest.json"), "utf8"),
    );
    expect(
      again.archive.films
        .map(
          (o: typeof alternative) => filmPath(o) + " " + o.receipt.final.sha256,
        )
        .sort(),
    ).toEqual(inventory(manifest));
    for (const n of [3, 4, 5, 6, 7]) {
      const r = manifest.revisions[n - 1];
      for (const ext of ["vtt", "srt"]) {
        const name = "r" + n + "-" + r.output.id.replace(/\.mp4$/, "." + ext);
        expect(readFileSync(db.mediaFile(current, name)!, "utf8")).toContain(
          "Texto histórico " + n,
        );
        expect(await sha256(join(savedAgain, "films", name))).toBe(
          await sha256(db.mediaFile(current, name)!),
        );
      }
    }
  } finally {
    vi.stubEnv("WORKSPACE_ROOT", work);
    vi.stubEnv("IMPORT_ROOT", inputs);
    vi.resetModules();
  }
});

test("reopen a private backup under a fresh ID, preserving all projects, controls and source hashes", async () => {
  vi.resetModules();
  const drive = join(tmp, "owner-drive");
  mkdirSync(drive);
  vi.stubEnv("HEIRLOOM_BACKUP_ROOT", drive);
  const api = await import("../src/server/functions/backup.server");
  const db = await import("../src/server/jobs/db");
  const old = db.get(id);
  const count = db.projects().length;
  const albumOrder = db.sources().folders.map((f) => f.id);
  const stale = await api.saveBackup({
    projectId: id,
    revision: 1,
    outputId: old.output!.id,
    originals: false,
    transcripts: false,
  });
  expect(stale).toMatchObject({
    error: expect.stringContaining("edición cambió"),
  });
  const ghost = "00000000-0000-0000-0000-000000000000";
  const partial = join(inputs, "Fuentes recuperadas " + ghost);
  const pendingTrack = join(inputs, ghost + "-" + old.grid!.musicHash);
  const initial = db.sources();
  mkdirSync(partial);
  writeFileSync(pendingTrack, "incomplete");
  expect(db.sources()).toEqual(initial);
  rmSync(partial, { recursive: true });
  rmSync(pendingTrack);
  const original = "Una copia en disco";
  cpSync(bundle, join(drive, original), { recursive: true });
  const info = await api.backupSummary(original);
  expect(info).toMatchObject({ revisions: 2, originals: 2, transcripts: true });
  expect((await api.backups()).folders).toEqual([original]);
  const changed = await api.recoverBackup(original, "0".repeat(64));
  expect(changed).toHaveProperty("error");
  expect(db.projects()).toHaveLength(count);
  const result = await api.recoverBackup(original, info.digest);
  expect(result).toHaveProperty("projectId");
  if (!result.projectId) throw Error(result.error);
  const local = db.get(result.projectId);
  expect(local.id).not.toBe(id);
  expect(db.get(id)).toEqual(old);
  expect(db.projects()).toHaveLength(count + 1);
  expect(
    db
      .sources()
      .folders.slice(0, albumOrder.length)
      .map((f) => f.id),
  ).toEqual(albumOrder);
  expect(local).toMatchObject({
    revision: 2,
    consent: false,
    limitedUse: false,
    mode: "manual",
    fromGooglePhotos: true,
    catalog: { projectId: local.id },
  });
  expect(local.edl!.acts).toEqual(old.edl!.acts);
  expect(local.edl!.catalogHash).toBe(hash(local.catalog));
  expect(db.editVersions(local.id, 2)).toHaveLength(1);
  expect(local.output?.receipt?.final.sha256).toBe(
    old.output?.receipt?.final.sha256,
  );
  expect(db.sourceTrack(local.musicId)).not.toBe(db.sourceTrack(old.musicId));
  expect(statSync(db.sourceTrack(local.musicId)!).mode & 0o077).toBe(0);
  expect(db.sources().music.at(-1)?.id).toBe(local.musicId);
  expect(await sha256(db.sourceTrack(local.musicId)!)).toBe(
    local.grid!.musicHash.split(".")[0],
  );
  expect(db.fromGoogle(db.sourceDirectory(local))).toBe(true);
  expect(db.sourceDirectory(local)).not.toBe(db.sourceDirectory(old));
  const next = join(tmp, "recovered-publication");
  await exportProject(local.id, next, opts);
  expect((await verifyProject(next)).revisions).toBe(2);
  const bad = "Daño parcial";
  cpSync(bundle, join(drive, bad), { recursive: true });
  writeFileSync(
    join(drive, bad, filmPath(read(bundle).revisions.at(-1)!.output)),
    "cambio",
  );
  const before = { folders: readdirSync(inputs), projects: readdirSync(work) };
  expect(await api.recoverBackup(bad, info.digest)).toHaveProperty("error");
  expect({ folders: readdirSync(inputs), projects: readdirSync(work) }).toEqual(
    before,
  );
  expect(db.projects()).toHaveLength(count + 1);
  const noMedia = await api.saveBackup({
    projectId: id,
    revision: 2,
    outputId: old.output!.id,
    originals: false,
    transcripts: false,
  });
  if (!("folder" in noMedia)) throw Error(noMedia.error);
  const start = db.sources().folders;
  const other = await api.recoverBackup(
    noMedia.folder,
    (await api.backupSummary(noMedia.folder)).digest,
  );
  expect(other).toHaveProperty("projectId");
  expect(db.sources().folders).toEqual(start);
  const changedPath = join(
    db.sourceDirectory(local),
    read(bundle).originals![0],
  );
  const preserved = readFileSync(changedPath);
  writeFileSync(changedPath, "wrong recovery bytes, same filename");
  db.command({
    projectId: local.id,
    action: "ingest",
    commandId: "reimport",
    expectedRevision: 2,
  });
  const { processJob } = await import("../src/server/effect/pipeline/run");
  await processJob(db.claim(local.id)!);
  const failed = db.get(local.id);
  expect(failed.run.status).toBe("failed");
  expect(failed.edl).toEqual(local.edl);
  expect(failed.catalog).toEqual(local.catalog);
  expect(failed.output).toEqual(local.output);
  expect(db.get(id)).toEqual(old);
  writeFileSync(changedPath, preserved);
  // A duplicate filename must not trigger fresh normalization into the
  // recovered source's existing, verified media path.
  const copy = join(
    db.sourceDirectory(local),
    "Other name" + changedPath.slice(changedPath.lastIndexOf(".")),
  );
  cpSync(changedPath, copy);
  const inode = local.catalog!.clips.map(
    (c) => statSync(db.artifact(local, c.proxyId)).ino,
  );
  db.command({
    projectId: local.id,
    action: "retry",
    runId: failed.run.id,
    expectedRevision: 2,
    commandId: "recover-fixed",
  });
  await processJob(db.claim(local.id)!);
  const redone = db.get(local.id);
  expect(redone.run.status, redone.run.error).toBe("succeeded");
  expect(redone.catalog).toEqual(local.catalog);
  expect(
    redone.catalog!.clips.map(
      (c) => statSync(db.artifact(redone, c.proxyId)).ino,
    ),
  ).toEqual(inode);
  expect(redone.evidence).toEqual(local.evidence);
  expect(redone.revision).toBe(3);
  expect(redone.output?.revision).toBe(3);
  expect(db.editVersions(local.id, 3).map((x) => x.revision)).toEqual([2, 1]);
  vi.stubEnv("HEIRLOOM_BACKUP_ROOT", join(tmp, "missing-disk"));
  await expect(api.backups()).rejects.toThrow();
  expect(existsSync(join(tmp, "missing-disk"))).toBe(false);
  vi.stubEnv("HEIRLOOM_BACKUP_ROOT", "");
});

test("all verified renders travel after recent history has rotated", async () => {
  const sql = new DatabaseSync(join(work, "jobs.sqlite"));
  const destination = join(tmp, "rotated-films");
  try {
    const rows = sql
      .prepare(
        "SELECT rev,movie FROM published_films WHERE project=? ORDER BY rev",
      )
      .all(id);
    expect(rows.map((r) => r.rev)).toEqual([1, 2]);
    // Simulate a prior engine producing previously approved bytes for the
    // same revision. The five recent comparisons no longer mention this pair.
    const extra = structuredClone(read(bundle).revisions[0].output);
    const other = { ...extra, revision: 2 };
    sql
      .prepare("INSERT INTO published_films VALUES(?,?,?,?)")
      .run(id, 2, other.id, JSON.stringify(other));
    await exportProject(id, destination, opts);
    expect(
      read(destination).playbackHistory.some(
        (o) => o.revision === 2 && o.id === other.id,
      ),
    ).toBe(true);
    expect(await sha256(join(destination, filmPath(other)))).toBe(
      other.receipt.final.sha256,
    );
  } finally {
    sql
      .prepare(
        "DELETE FROM published_films WHERE project=? AND rev=2 AND movie<>?",
      )
      .run(id, approved.output!.id);
    sql.close();
  }
});

test("originals needed only by a different edit don't count toward the current album limit", async () => {
  const { selectionFiles } = await import("../src/server/jobs/selection");
  const folder = join(tmp, "two-edits");
  mkdirSync(folder);
  const past = Array.from({ length: 150 }, (_, i) => hash(["other", i]));
  for (const name of [...past, "today"])
    writeFileSync(join(folder, name + ".mp4"), "test");
  expect(() => selectionFiles(folder)).toThrow(/150/);
  expect(
    selectionFiles(folder, false, {
      archive: {
        originals: true,
        films: [],
        captionFilms: [],
        originalHashes: past,
      },
      catalog: approved.catalog,
    }),
  ).toEqual(["today.mp4"]);
});

test("private notes require separate consent, matching project and bytes, and restore offline with no Home permission", async () => {
  vi.resetModules();
  const drive = join(tmp, "notebooks");
  mkdirSync(drive);
  vi.stubEnv("HEIRLOOM_BACKUP_ROOT", drive);
  const api = await import("../src/server/functions/backup.server");
  const db = await import("../src/server/jobs/db");
  const { readRow, readStore, writeStore } =
    await import("../src/server/editorial/year-store");
  const { emptyNotes } = await import("../src/server/editorial/years");
  const notebook = join(work, "private-years.sqlite");
  const old = db.get(id);
  const other = db.projects().find((p) => p.name === "UNRELATED-PROJECT")!;
  expect(await api.availableNotes(id)).toEqual({ count: 0, revision: 0 });
  const empty = join(tmp, "no-notes");
  expect((await exportProject(id, empty, { ...opts, notes: true })).notes).toBe(
    0,
  );
  expect(read(empty)).toEqual(read(bundle));
  expect(existsSync(notebook)).toBe(false);
  // Fictional labels and evidence. One source used to be in this notebook
  // but was removed before any preserved publication.
  const entries = old.catalog!.clips.map((c, i) => ({
    sourceHash: c.sourceHash,
    ...(i
      ? { year: { from: 1925, to: 1927 }, exclude: true }
      : { year: 1996, month: 7, day: 1 }),
    event: "Feria ficticia",
    evidence: "PRIVATE-NOTE-" + i,
  }));
  const foreign = {
    ...entries[0],
    sourceHash: hash("foreign"),
    evidence: "OTHER-SOURCE",
  };
  const localState = {
    ...emptyNotes,
    entries: [...entries, foreign],
    albumEvents: [entries[0].sourceHash],
    voiceMarks: [
      {
        sourceHash: entries[0].sourceHash,
        inFrame: 5,
        outFrame: 17,
        words: "PRIVATE-PHRASE",
      },
    ],
    home: true,
    dismissed: [hash("dismissed")],
    opened: [hash("opened")],
  };
  writeStore(work, (sql) => {
    const insert = sql.prepare(
      "INSERT INTO memories(project,revision,data) VALUES (?,8,?)",
    );
    insert.run(id, JSON.stringify(localState));
    insert.run(
      other.id,
      JSON.stringify({
        ...emptyNotes,
        entries: [{ ...entries[0], evidence: "OTHER-PROJECT" }],
      }),
    );
  });
  const choice = {
    projectId: id,
    outputId: old.output!.id,
    revision: old.revision,
    transcripts: true,
    originals: true,
  };
  const count = await api.availableNotes(id);
  expect(count).toEqual({ count: 2, revision: 8 });
  const stale = await api.saveBackup({ ...choice, notesRevision: 7 });
  expect(stale).toMatchObject({
    error: expect.stringContaining("notas cambiaron"),
  });
  expect(readdirSync(drive)).toEqual([]);
  const ordinary = await api.saveBackup(choice);
  if (!("folder" in ordinary)) throw Error(ordinary.error);
  expect(read(join(drive, ordinary.folder))).toEqual(read(bundle));
  expect(await api.backupSummary(ordinary.folder)).toMatchObject({ notes: 0 });
  const withNotes = join(drive, "opt-in");
  const saved = cli("export", id, withNotes, "--include-notes");
  expect(saved.status, saved.stderr).toBe(0);
  expect(saved.stdout + saved.stderr).not.toMatch(/PRIVATE-NOTE|OTHER-/);
  const m = read(withNotes);
  expect(m).toMatchObject({
    version: 1,
    notes: entries,
    includeTranscripts: false,
    originals: null,
  });
  expect(m.notes).toEqual(entries);
  const json = readFileSync(join(withNotes, "project.json"), "utf8");
  expect(json).not.toMatch(
    /OTHER-|albumEvents|voiceMarks|PRIVATE-PHRASE|dismissed|opened|"home"|PRIVATE-PROVIDER|Una línea de prueba/,
  );
  expect(readFileSync(join(withNotes, "RECUPERAR.txt"), "utf8")).toContain(
    "notas privadas sin cifrar (2)",
  );
  const report = cli("verify", withNotes);
  expect(report.status, report.stderr).toBe(0);
  expect(report.stdout).toContain("Notas privadas sin cifrar: 2");
  expect(report.stdout).not.toContain("PRIVATE-NOTE");
  const dest = join(tmp, "offline-notes");
  renameSync(join(tmp, "source"), join(tmp, "detached-notes-source"));
  try {
    const result = cli("restore", withNotes, dest);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).not.toContain("PRIVATE-NOTE");
    const work = join(dest, "workspace");
    expect(statSync(join(work, "private-years.sqlite")).mode & 0o777).toBe(
      0o600,
    );
    expect(readStore(work, (sql) => readRow(id, sql))).toEqual({
      revision: 1,
      state: { ...emptyNotes, entries },
    });
    expect(readFileSync(join(work, id, "manifest.json"), "utf8")).not.toContain(
      "PRIVATE-NOTE",
    );
    const next = join(tmp, "offline-next");
    await exportProject(id, next, {
      work,
      inputs: join(dest, "imports"),
      originals: false,
      transcripts: false,
      notes: true,
    });
    expect(read(next).notes).toEqual(entries);
  } finally {
    renameSync(join(tmp, "detached-notes-source"), join(tmp, "source"));
  }
  const explicit = await api.saveBackup({
    ...choice,
    notesRevision: count!.revision,
  });
  if (!("folder" in explicit)) throw Error(explicit.error);
  const summary = await api.backupSummary(explicit.folder);
  if (summary.kind !== "project") throw Error("Unexpected backup scope");
  expect(summary.notes).toBe(2);
  expect(JSON.stringify(summary)).not.toContain("PRIVATE-NOTE");
  // Fail *after* the notebook insert, then check both rollback and a clean retry.
  const before = db.projects();
  const jobs = new DatabaseSync(join(work, "jobs.sqlite"));
  try {
    jobs.exec(
      "CREATE TRIGGER fail_registration BEFORE INSERT ON projects BEGIN SELECT RAISE(ABORT,'synthetic failure'); END;",
    );
    expect(
      await api.recoverBackup(explicit.folder, summary.digest),
    ).toHaveProperty("error");
    expect(db.projects()).toEqual(before);
    expect(
      readStore(work, (sql) =>
        sql!.prepare("SELECT project FROM memories").all(),
      ),
    ).toHaveLength(2);
  } finally {
    jobs.exec("DROP TRIGGER IF EXISTS fail_registration");
    jobs.close();
  }
  const copy = await api.recoverBackup(explicit.folder, summary.digest);
  if (!copy.projectId) throw Error(copy.error);
  const years = await import("../src/server/functions/years.server");
  expect(years.getYearNotes(copy.projectId)).toMatchObject({
    entries,
    home: false,
    discarded: 0,
    revision: 1,
    ideas: [],
  });
  expect(readStore(work, (sql) => readRow(id, sql)).state).toEqual(localState);
  expect(db.get(id)).toEqual(old);
  expect(JSON.stringify(db.get(copy.projectId))).not.toContain("PRIVATE-NOTE");
  expect(db.get(copy.projectId).consent).toBe(false);

  const { transferPhrases } =
    await import("../src/server/functions/phrase-transfer.server");
  const selection = { projectId: id, selection: [entries[0].sourceHash] };
  const outbound = await transferPhrases(selection);
  const { file } = await transferPhrases({
    ...selection,
    approval: { review: outbound.review, consent: true },
  });
  const request = { projectId: copy.projectId, json: file };
  const review = await transferPhrases(request);
  expect(review.projectName).toBe(db.get(copy.projectId).name);
  expect(review.rows[0].exists).toBe(false);
  expect(years.getYearNotes(copy.projectId).voiceMarks).toEqual([]);
  const applied = await transferPhrases({
    ...request,
    approval: { review: review.review, consent: true },
  });
  expect(applied.added).toBe(1);
  expect(years.getYearNotes(copy.projectId).voiceMarks).toEqual(
    localState.voiceMarks,
  );
  expect(readStore(work, (sql) => readRow(id, sql)).state).toEqual(localState);
  const savedAgain = join(tmp, "new-copy-notes");
  await exportProject(copy.projectId, savedAgain, {
    ...opts,
    originals: false,
    transcripts: false,
    notes: true,
  });
  const exported = readFileSync(join(savedAgain, "project.json"), "utf8");
  expect(exported).not.toContain(hash(id));
  expect(exported).not.toContain("PRIVATE-PHRASE");
});

test("invalid notebook fields, foreign sources and duplicate notes invalidate even a rechecksummed v1 index", async () => {
  const dir = join(tmp, "bad-notes");
  cpSync(bundle, dir, { recursive: true });
  const m = read(dir);
  const note = {
    sourceHash: m.revisions[0].catalog.clips[0].sourceHash,
    year: 2001,
    event: "PRIVATE-DATA",
    evidence: "PRIVATE-DATA",
  };
  const path = join(dir, "project.json");
  const index = join(dir, "SHA256SUMS");
  const sums = readFileSync(index, "utf8");
  for (const notes of [
    [],
    [note, note],
    [{ ...note, home: true }],
    [{ ...note, month: 2, day: 29 }],
    [{ ...note, sourceHash: hash("foreign") }],
    [{ ...note, exclude: "yes" }],
  ]) {
    writeFileSync(path, JSON.stringify({ ...m, notes }));
    writeFileSync(
      index,
      sums.replace(
        /^[a-f0-9]{64}  project\.json$/m,
        (await sha256(path)) + "  project.json",
      ),
    );
    await expect(verifyProject(dir)).rejects.toThrow(
      /^(?!.*PRIVATE-DATA).*(índice|nota)/,
    );
  }
  const dest = join(tmp, "never-created");
  const result = cli("restore", dir, dest);
  expect(result.status).toBe(1);
  expect(result.stdout + result.stderr).not.toContain("PRIVATE-DATA");
  expect(existsSync(dest)).toBe(false);
});

test("private family credits require a matching local-use project, unique actual sources and bounded text", () => {
  const base = read(bundle);
  const sourceHash = base.revisions[0].catalog.clips[0].sourceHash;
  const row = {
    sourceHash,
    credit: "Aunt",
    context: "Original account",
    clarification: "Later correction",
  };
  const m = { ...base, familyLocal: true, contributions: [row] };
  expect(readManifest(m).contributions).toEqual([row]);
  for (const invalid of [
    { ...m, familyLocal: undefined },
    { ...m, contributions: [row, row] },
    { ...m, contributions: [{ ...row, sourceHash: hash("another family") }] },
    { ...m, contributions: [{ ...row, credit: "X".repeat(81) }] },
    { ...m, contributions: [{ ...row, context: "Y".repeat(401) }] },
  ])
    expect(() => readManifest(invalid)).toThrow();
});
