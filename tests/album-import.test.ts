import { afterAll, beforeAll, expect, test, vi } from "vitest";
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { tmpdir } from "node:os";

const sandbox = mkdtempSync(join(tmpdir(), "heirloom-album-"));
const root = join(sandbox, "imports");
const png = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKElEQVR4nO3NsQ0AAAzCMP5/un0CNkuZ41wybXsHAAAAAAAAAAAAxR4yw/wuPL6QkAAAAABJRU5ErkJggg==",
  "base64",
);
let receive: typeof import("../src/server/functions/import.server").receive;
beforeAll(async () => {
  vi.stubEnv("IMPORT_ROOT", root);
  vi.stubEnv("WORKSPACE_ROOT", join(sandbox, "workspace"));
  ({ receive } = await import("../src/server/functions/import.server"));
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(sandbox, { force: true, recursive: true });
});
// Equal names and recurring byte-identical copies are separate selections.
function payload(i: number) {
  return i % 8 === 0 ? "repeated" : "item " + i;
}
function upload(photos: number, videos: number, withTrack = false) {
  const data = new FormData();
  for (let i = 0; i < videos + photos; i++) {
    const ext = i < videos ? "mov" : "jpg";
    data.append("media", new Blob([payload(i)]), "detalle." + ext);
  }
  if (withTrack) data.append("media", new Blob(["audio"]), "ambiente.wav");
  return post(data);
}
function post(data: FormData) {
  return receive(
    new Request("http://127.0.0.1:3000/api/import", {
      method: "POST",
      body: data,
      headers: { "X-Heirloom-Import": "1" },
    }),
  );
}

test.each([
  [200, 30],
  [1000, 150],
  [0, 150],
])(
  "%i fotos y %i vídeos conservan el orden y los bytes con una pista aparte",
  async (photos, videos) => {
    const before = readdirSync(root);
    const response = await upload(photos, videos, true);
    expect(response.status).toBe(200);
    const batch = await response.json();
    expect(batch).toMatchObject({
      photos: photos > 0,
      folderId: expect.any(String),
      musicId: expect.any(String),
    });
    const entries = readdirSync(root).filter((name) => !before.includes(name));
    expect(entries).toHaveLength(2);
    const folder = join(
      root,
      entries.find((f) => !f.endsWith(".wav"))!,
    );
    const { albumPreview } = await import("../src/server/jobs/db");
    expect(albumPreview(batch.folderId)).toEqual({
      photos,
      videos,
      emptyPhotos: 0,
      emptyVideos: 0,
      fromGoogle: false,
      version: batch.albumVersion,
    });
    const { selectionFiles } = await import("../src/server/jobs/selection");
    const media = selectionFiles(folder, photos > 0);
    expect(media).toHaveLength(videos + photos);
    expect(media.filter((f) => f.endsWith(".mov"))).toHaveLength(videos);
    expect(media.map((f) => readFileSync(join(folder, f), "utf8"))).toEqual(
      Array.from({ length: photos + videos }, (_, i) => payload(i)),
    );
    expect(
      readFileSync(
        join(
          root,
          entries.find((f) => f.endsWith(".wav"))!,
        ),
        "utf8",
      ),
    ).toBe("audio");
    if (photos + videos === 1150) {
      const { invoke } = await import("../src/server/agent/headless");
      const permissions = {
        write: true,
        allowExternal: false,
        labels: false,
        transcripts: false,
      };
      const command = {
        action: "create",
        commandId: "large",
        name: "Álbum",
        folderId: batch.folderId,
        musicId: batch.musicId,
        targetFrames: 180,
        photos: true,
      };
      expect(
        await invoke(
          "command",
          { command: { ...command, mode: "automatic", consent: true } },
          permissions,
        ),
      ).toMatchObject({ ok: false, error: { code: "external_disabled" } });
      expect(
        await invoke(
          "command",
          { command: { ...command, mode: "automatic" } },
          { ...permissions, allowExternal: true },
        ),
      ).toMatchObject({ ok: false, error: { code: "consent_required" } });
      expect(await invoke("command", { command }, permissions)).toMatchObject({
        ok: true,
      });
      const db = await import("../src/server/jobs/db");
      const projects = db
        .projects()
        .filter((project) => project.folderId === batch.folderId);
      expect(projects).toHaveLength(1);
      expect(projects[0]).toMatchObject({
        mode: "manual",
        consent: false,
        folderId: batch.folderId,
        photos: true,
      });
      expect(
        selectionFiles(db.sourceDirectory(projects[0]), true, projects[0]),
      ).toEqual(media);
    }
    if (photos + videos === 1150 || (videos === 150 && !photos)) {
      writeFileSync(join(folder, "extra.mov"), "extra");
      expect(() => selectionFiles(folder, photos > 0)).toThrow(
        String(photos + videos),
      );
    }
  },
);

test("la revisión del álbum se limita a la carpeta visible y caduca si cambia una toma", async () => {
  const { albumPreview, command, projects, sources } =
    await import("../src/server/jobs/db");
  const { hash } = await import("../src/server/editorial/bounds");
  const { pickerMarker } = await import("../src/server/jobs/selection");
  const { familyMarker } = await import("../src/server/family/source");
  const make = (name: string) => {
    const dir = join(root, name);
    mkdirSync(dir);
    return dir;
  };
  const dir = make("Álbum con fotos privadas");
  const id = hash("Álbum con fotos privadas");
  make(".ingest-prueba");
  const family = make("Aportes familiares 1234567890abcdef");
  writeFileSync(join(family, familyMarker), "");
  writeFileSync(join(dir, "memoria.JPG"), "original");
  writeFileSync(join(dir, "pista.wav"), "música");
  symlinkSync(join(dir, "memoria.JPG"), join(dir, "enlace.png"));
  symlinkSync(dir, join(root, "atajo"));
  expect(albumPreview(id)).toMatchObject({ photos: 1, videos: 0 });
  const before = albumPreview(id).version;
  writeFileSync(join(dir, "memoria.JPG"), "otra foto");
  const current = albumPreview(id).version;
  expect(current).not.toBe(before);
  const create = {
    action: "create",
    commandId: "reopen-stale",
    folderId: id,
    musicId: "walzer-tender",
    name: "Una foto",
    photos: true,
    mode: "manual",
    targetFrames: 90,
  };
  expect(() => command(create, before)).toThrow("La carpeta cambió");
  expect(projects().some((p) => p.folderId === id)).toBe(false);
  const receipt = command(create, current);
  rmSync(join(dir, "memoria.JPG"));
  expect(command(create, current)).toEqual(receipt);
  expect(albumPreview(id)).toMatchObject({ photos: 0, videos: 0 });
  writeFileSync(join(dir, "vacío.webm"), "");
  expect(albumPreview(id)).toMatchObject({
    photos: 0,
    videos: 1,
    emptyVideos: 1,
  });
  writeFileSync(join(dir, pickerMarker), "");
  expect(albumPreview(id).fromGoogle).toBe(true);
  expect(JSON.stringify(albumPreview(id))).not.toMatch(
    /memoria|privadas|vacío|webm/,
  );
  expect(sources().folders.find((f) => f.id === id)).not.toHaveProperty(
    "version",
  );
  for (const unavailable of [
    "../",
    "atajo",
    "Aportes familiares 1234567890abcdef",
    ".ingest-prueba",
  ])
    expect(() => albumPreview(hash(unavailable))).toThrow();
  rmSync(dir, { recursive: true });
  rmSync(join(root, ".ingest-prueba"), { recursive: true });
  expect(() => albumPreview(id)).toThrow();
});

test("ni una selección excesiva ni una pista sobrante dejan copias parciales", async () => {
  const before = readdirSync(root);
  for (const [photos, videos] of [
    [1001, 150],
    [0, 151],
  ]) {
    expect((await upload(photos, videos, true)).status).toBe(400);
    expect(readdirSync(root)).toEqual(before);
  }
  for (const extra of [
    new File(["pista"], "segunda.mp3"),
    new File([], "vacía.jpg"),
  ]) {
    const data = new FormData();
    data.append("media", new Blob(["audio"]), "ambiente.wav");
    data.append("media", new Blob(["photo"]), "foto.jpg");
    data.append("media", extra);
    expect((await post(data)).status).toBe(400);
    expect(readdirSync(root)).toEqual(before);
  }
});

test("cancelar durante la copia elimina los archivos preparados", async () => {
  // A second import can already be preparing a selection in the same root.
  const other = join(root, ".ingest-!previous");
  mkdirSync(other);
  writeFileSync(join(other, "source"), "unrelated");
  const before = readdirSync(root);
  const controller = new AbortController();
  const body = new ReadableStream<Uint8Array>({
    start(stream) {
      stream.enqueue(
        new TextEncoder().encode(
          '--partial\r\nContent-Disposition: form-data; name="media"; filename="music.wav"\r\n\r\ntrack\r\n' +
            '--partial\r\nContent-Disposition: form-data; name="media"; filename="foto.jpg"\r\n\r\n' +
            "a".repeat(131072),
        ),
      );
    },
  });
  const response = receive(
    new Request("http://127.0.0.1:3000/api/import", {
      method: "POST",
      body,
      duplex: "half",
      signal: controller.signal,
      headers: {
        "Content-Type": "multipart/form-data; boundary=partial",
        "X-Heirloom-Import": "1",
      },
    } as RequestInit),
  );
  try {
    await vi.waitFor(() => {
      const pending = readdirSync(root).find(
        (name) => name.startsWith(".ingest-") && !before.includes(name),
      );
      expect(pending && readdirSync(join(root, pending))).toContain("track");
    });
  } finally {
    controller.abort();
  }
  expect((await response).status).toBe(400);
  expect(readdirSync(root)).toEqual(before);
  expect(readFileSync(join(other, "source"), "utf8")).toBe("unrelated");
  rmSync(other, { recursive: true });
});

test("un álbum anterior conserva el orden y los lotes de Google conservan sus límites", async () => {
  const { selectionFiles, pickerMarker } =
    await import("../src/server/jobs/selection");
  const dir = join(root, "Anterior");
  mkdirSync(dir);
  const names = Array.from(
    { length: 31 },
    (_, i) => String(i + 1).padStart(3, "0") + "-toma.mov",
  );
  for (const name of [...names].reverse())
    writeFileSync(join(dir, name), "toma");
  expect(selectionFiles(dir)).toEqual(names);
  writeFileSync(join(dir, pickerMarker), "");
  expect(() => selectionFiles(dir)).toThrow("30");
  for (let i = 0; i < 200; i++) writeFileSync(join(dir, i + ".jpg"), "foto");
  expect(() => selectionFiles(dir, true)).toThrow("230");
});

// Stand in for the decoder only. The worker still checks and publishes the
// master, proxy and posters before making any provider request.
const prepareTestPhoto: typeof import("../src/server/media/photo").indexPhoto =
  async (_input, _filter, clipId, temp) => {
    const proxyId = clipId + "-6.mp4";
    const keyframeIds = [1, 2, 3].map((i) => clipId + "-6-" + i + ".jpg");
    for (const id of [clipId + "-still.mkv", proxyId, ...keyframeIds])
      writeFileSync(temp(id), id);
    return {
      frames: 120,
      proxyId,
      keyframeIds,
      sampleFrames: [1, 2, 3],
      encoder: "ffv1",
      motion: 0,
      signature: "0",
      photoRgb: "",
      focusFrame: 60,
      wavId: null,
      audioOffsetSamples: 0,
    };
  };

test("un duplicado se prepara una vez y una duración imposible se rechaza antes de analizar", async () => {
  const db = await import("../src/server/jobs/db");
  const process = await import("../src/server/media/process");
  const rhythm = await import("../src/server/media/rhythm");
  const photo = await import("../src/server/media/photo");
  const index = await import("../src/server/effect/pipeline/index-clips");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const folder = join(root, "Copias");
  mkdirSync(folder);
  for (const name of ["001.jpg", "002.jpg", "003.jpg"])
    writeFileSync(join(folder, name), "same");
  writeFileSync(join(root, "bed.wav"), "bed");
  const { folders, music } = db.sources();
  const { projectId } = db.command({
    action: "create",
    commandId: "short-source",
    name: "Copias",
    photos: true,
    mode: "fixture",
    folderId: folders.find((f) => f.label === "Copias")!.id,
    musicId: music.find((f) => f.label === "bed.wav")!.id,
    targetFrames: 180,
  });
  const stream = {
    index: 0,
    codec_type: "video",
    codec_name: "mjpeg",
    width: 32,
    height: 32,
    nb_frames: "1",
    color_transfer: "bt709",
    duration: "10",
    avg_frame_rate: "30/1",
    start_time: "0",
  };
  vi.spyOn(process, "probe").mockImplementation(
    async (_path, _signal, isPhoto) => {
      const streams = isPhoto
        ? [stream]
        : [{ ...stream, codec_type: "audio", codec_name: "pcm_s16le" }];
      return {
        hasAudioStream: !isPhoto,
        seconds: 10,
        containerSeconds: 10,
        chapterCount: 0,
        tags: undefined,
        fps: 30,
        streams,
        video: isPhoto ? stream : undefined,
        audio: process.chooseAudio(streams),
      };
    },
  );
  vi.spyOn(rhythm, "analyze").mockImplementation(async (_path, musicHash) => ({
    musicHash,
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  }));
  const prepare = vi
    .spyOn(photo, "indexPhoto")
    .mockImplementation(prepareTestPhoto);
  const paid = vi.spyOn(index, "indexClips").mockImplementation(() => {
    throw Error("analysis started");
  });
  try {
    await processJob(db.claim(projectId)!);
    expect(db.get(projectId)).toMatchObject({
      run: {
        status: "failed",
        availableFrames: 120,
        error: expect.stringContaining("4.0 s"),
      },
      usage: [],
    });
    expect(prepare).toHaveBeenCalledTimes(1);
    expect(paid).not.toHaveBeenCalled();
    const { invoke } = await import("../src/server/agent/headless");
    const local = {
      write: false,
      allowExternal: false,
      labels: false,
      transcripts: false,
    };
    for (const method of ["project", "wait"]) {
      const state = await invoke(
        method,
        method === "project"
          ? { projectId }
          : { projectId, after: "prior", timeoutMs: 0 },
        local,
      );
      expect(state).toMatchObject({
        ok: true,
        status: "failed",
        clipCount: 0,
        selectionSummary: { files: 3, distinct: 1, duplicates: 2, excluded: 0 },
        targetFrames: 180,
        shorterTargetFrames: 120,
      });
      expect(JSON.stringify(state)).not.toMatch(
        /Copias|bed\.wav|Solo hay|001\.jpg/,
      );
    }
    const { shorterTarget } = await import("../src/assembly");
    const failed = db.get(projectId);
    expect(shorterTarget({ ...failed, musicFrames: 80 })).toBe(80);
    expect(shorterTarget({ ...failed, musicFrames: 44 })).toBeUndefined();
    expect(
      shorterTarget({ ...failed, indexErrors: { alpha: "pending" } }),
    ).toBeUndefined();
    expect(
      shorterTarget({ ...failed, run: { ...failed.run, status: "running" } }),
    ).toBeUndefined();
    db.command({
      action: "shorterTarget",
      commandId: "shorten",
      projectId,
      expectedRevision: 1,
      targetFrames: 120,
    });
    expect(shorterTarget(db.get(projectId))).toBeUndefined();
    await processJob(db.claim(projectId)!);
    expect(paid).toHaveBeenCalledOnce();
  } finally {
    vi.restoreAllMocks();
  }
});

test("una extensión incorrecta no descarta las copias PNG válidas que esperan al mismo decodificador", async () => {
  const { Effect } = await import("effect");
  const { MediaProbe } = await import("../src/server/effect/services");
  const { MediaProbeLive } = await import("../src/server/media/ingest");
  const media = await import("../src/server/media/process");
  const db = await import("../src/server/jobs/db");
  const dir = join(root, "Extensiones");
  mkdirSync(dir);
  // A 32 × 32 solid red PNG, including in files bearing a JPEG suffix.
  for (const name of ["mala.jpg", "otra.jpg", "foto.png", "copia.png"])
    writeFileSync(join(dir, name), png);
  const { projectId } = db.command({
    action: "create",
    commandId: "extensiones",
    name: "Extensiones",
    photos: true,
    folderId: db.sources().folders.find((f) => f.label === "Extensiones")!.id,
    musicId: "walzer-tender",
    targetFrames: 120,
  });
  const project = db.get(projectId);
  mkdirSync(db.artifact(project, ""), { recursive: true });
  const service = await Effect.runPromise(
    MediaProbe.pipe(
      Effect.provide(
        MediaProbeLive(project, dir, mkdtempSync(join(sandbox, "decoder-"))),
      ),
    ),
  );
  const probe = vi.spyOn(media, "probe");
  const ingest = (name: string) => Effect.runPromise(service.ingest(name));
  const first = expect(ingest("mala.jpg")).rejects.toThrow();
  try {
    await vi.waitFor(() => expect(probe).toHaveBeenCalled(), { interval: 1 });
    const [photo, copy] = await Promise.all([
      ingest("foto.png"),
      ingest("copia.png"),
      expect(ingest("otra.jpg")).rejects.toThrow(),
      first,
    ]);
    expect(photo).toMatchObject({ photo: true, frames: 120 });
    expect(copy.clipId).toEqual(photo.clipId);
    expect(probe).toHaveBeenCalledTimes(2);
  } finally {
    probe.mockRestore();
  }
});

test.each(["huella", "sondeo"])(
  "una copia intacta se prepara cuando el primer original cambia durante %s",
  async (phase) => {
    const { Effect } = await import("effect");
    const { MediaProbe } = await import("../src/server/effect/services");
    const { MediaProbeLive, fingerprint } =
      await import("../src/server/media/ingest");
    const media = await import("../src/server/media/process");
    const db = await import("../src/server/jobs/db");
    const name = "Copias durante " + phase;
    const dir = join(root, name);
    mkdirSync(dir);
    const original = join(dir, "original.png");
    const copy = join(dir, "copia.png");
    writeFileSync(original, png);
    writeFileSync(copy, png);
    const digest = await fingerprint(copy);
    const { projectId } = db.command({
      action: "create",
      commandId: "cambio-" + phase,
      name,
      photos: true,
      folderId: db.sources().folders.find((f) => f.label === name)!.id,
      musicId: "walzer-tender",
      targetFrames: 120,
    });
    const p = db.get(projectId);
    mkdirSync(db.artifact(p, ""), { recursive: true });
    const tmp = mkdtempSync(join(sandbox, "decoder-"));
    const service = await Effect.runPromise(
      MediaProbe.pipe(Effect.provide(MediaProbeLive(p, dir, tmp))),
    );
    const open = fs.createReadStream;
    const originalProbe = media.probe;
    let replaced = false;
    const replace = () => {
      writeFileSync(original, "cambió el original");
      replaced = true;
    };
    if (phase === "huella") {
      vi.spyOn(fs, "createReadStream").mockImplementation((path, options) => {
        const stream = open(path, options);
        if (path === original && !replaced) stream.once("end", replace);
        return stream;
      });
      syncBuiltinESMExports();
    }
    const probe = vi.spyOn(media, "probe").mockImplementation((...args) => {
      if (phase === "sondeo" && !replaced) replace();
      return originalProbe(...args);
    });
    try {
      const first = Effect.runPromise(service.ingest("original.png"));
      const attempt = Promise.allSettled([first]);
      await vi.waitFor(() => expect(replaced).toBe(true));
      const [accepted] = await Promise.allSettled([
        Effect.runPromise(service.ingest("copia.png")),
      ]);
      expect(accepted).toMatchObject({
        status: "fulfilled",
        value: { sourceHash: digest, photo: true, frames: 120 },
      });
      const [initial] = await attempt;
      if (phase === "sondeo") expect(initial).toEqual(accepted);
      else expect(initial.status).toBe("rejected");
      expect(probe).toHaveBeenCalledOnce();
      expect(readFileSync(copy)).toEqual(png);
      expect(readFileSync(original, "utf8")).toBe("cambió el original");
      expect(
        readdirSync(tmp).filter((name) => name.endsWith("-source.png")),
      ).toEqual([]);
    } finally {
      vi.restoreAllMocks();
      syncBuiltinESMExports();
    }
  },
);

test("acortar o reintentar una actualización fallida usa el álbum actual", async () => {
  const { Effect, Layer } = await import("effect");
  const db = await import("../src/server/jobs/db");
  const process = await import("../src/server/media/process");
  const rhythm = await import("../src/server/media/rhythm");
  const photo = await import("../src/server/media/photo");
  const index = await import("../src/server/effect/pipeline/index-clips");
  const ai = await import("../src/server/effect/services/ai");
  const { AiService } = await import("../src/server/effect/services");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const dir = join(root, "Selección actualizada");
  mkdirSync(dir);
  writeFileSync(join(dir, "01.jpg"), "first");
  writeFileSync(join(dir, "02.jpg"), "second");
  writeFileSync(join(root, "update-bed.wav"), "bed");
  vi.stubEnv("GEMINI_API_KEY", "fixture-only");
  const { folders, music } = db.sources();
  const { projectId } = db.command({
    action: "create",
    commandId: "update-create",
    name: "Selección actualizada",
    photos: true,
    mode: "automatic",
    consent: true,
    folderId: folders.find((f) => f.label === "Selección actualizada")!.id,
    musicId: music.find((f) => f.label === "update-bed.wav")!.id,
    targetFrames: 180,
  });
  const stream = {
    index: 0,
    codec_type: "video",
    codec_name: "mjpeg",
    width: 32,
    height: 32,
    nb_frames: "1",
    color_transfer: "bt709",
    duration: "10",
    avg_frame_rate: "30/1",
    start_time: "0",
  };
  vi.spyOn(process, "probe").mockImplementation(
    async (_path, _signal, isPhoto) => {
      const streams = isPhoto
        ? [stream]
        : [{ ...stream, codec_type: "audio", codec_name: "pcm_s16le" }];
      return {
        hasAudioStream: !isPhoto,
        seconds: 10,
        containerSeconds: 10,
        chapterCount: 0,
        tags: undefined,
        fps: 30,
        streams,
        video: isPhoto ? stream : undefined,
        audio: process.chooseAudio(streams),
      };
    },
  );
  vi.spyOn(rhythm, "analyze").mockImplementation(async (_path, musicHash) => ({
    musicHash,
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  }));
  vi.spyOn(photo, "indexPhoto").mockImplementation(prepareTestPhoto);
  const indexed = vi.spyOn(index, "indexClips").mockImplementation((p, clips) =>
    Effect.succeed({
      clips: [...clips],
      errors: {},
      evidence: p.evidence ?? {},
    }),
  );
  const direct = vi.fn(() => Effect.die(Error("dirección simulada")));
  vi.spyOn(ai, "AiServiceLive").mockReturnValue(
    Layer.succeed(AiService, {
      index: () => Effect.die(Error("análisis inesperado")),
      direct,
    }),
  );
  try {
    const run = () => processJob(db.claim(projectId)!);
    await run();
    const initial = db.get(projectId);
    expect(initial.run.status).toBe("failed");
    expect(initial.edl).toBeUndefined();
    expect(initial.catalog?.clips).toHaveLength(2);
    expect(direct).toHaveBeenCalledOnce();
    indexed.mockClear();
    direct.mockClear();

    rmSync(join(dir, "01.jpg"));
    rmSync(join(dir, "02.jpg"));
    writeFileSync(join(dir, "03.jpg"), "third");
    db.command({
      action: "index",
      commandId: "update-index",
      projectId,
      expectedRevision: 1,
    });
    await run();
    const short = db.get(projectId);
    expect(short.run).toMatchObject({ status: "failed", availableFrames: 120 });
    expect(indexed).not.toHaveBeenCalled();
    expect(direct).not.toHaveBeenCalled();

    db.command({
      action: "retry",
      commandId: "update-retry",
      projectId,
      expectedRevision: 1,
      runId: short.run.id,
    });
    await run();
    expect(db.get(projectId).run).toMatchObject({
      status: "failed",
      availableFrames: 120,
    });
    expect(indexed).not.toHaveBeenCalled();
    expect(direct).not.toHaveBeenCalled();

    db.command({
      action: "shorterTarget",
      commandId: "update-shorten",
      projectId,
      expectedRevision: 1,
      targetFrames: 120,
    });
    await run();
    const shortened = db.get(projectId);
    expect(indexed).toHaveBeenCalledOnce();
    expect(direct).toHaveBeenCalledOnce();
    expect(shortened.catalog?.clips).toHaveLength(1);
    expect(shortened.catalog?.clips[0].sourceHash).not.toBe(
      initial.catalog?.clips[0].sourceHash,
    );
    expect(shortened.catalog?.clips[0].sourceHash).not.toBe(
      initial.catalog?.clips[1].sourceHash,
    );
    expect(shortened.selectionSummary).toMatchObject({ files: 1, distinct: 1 });
  } finally {
    vi.restoreAllMocks();
  }
});

test("si falla el espacio para una foto no se cobra un álbum parcial ni se excluye la toma", async () => {
  const { Effect } = await import("effect");
  const db = await import("../src/server/jobs/db");
  const index = await import("../src/server/effect/pipeline/index-clips");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const name = "Sin espacio";
  const dir = join(root, name);
  mkdirSync(dir);
  writeFileSync(join(dir, "01.png"), png);
  writeFileSync(join(dir, "02.png"), Buffer.concat([png, Buffer.alloc(1)]));
  const { projectId } = db.command({
    action: "create",
    commandId: "espacio",
    name,
    photos: true,
    mode: "fixture",
    folderId: db.sources().folders.find((f) => f.label === name)!.id,
    musicId: "walzer-tender",
    targetFrames: 90,
  });
  const paid = vi
    .spyOn(index, "indexClips")
    .mockImplementation(() => Effect.die(Error("analysis started")));
  const copy = fs.promises.copyFile;
  vi.spyOn(fs.promises, "copyFile").mockImplementation(async (...args) => {
    if (args[0] === join(dir, "02.png"))
      throw Object.assign(new Error("full"), { code: "ENOSPC" });
    return copy(...args);
  });
  syncBuiltinESMExports();
  try {
    await processJob(db.claim(projectId)!);
    const failed = db.get(projectId);
    expect(paid).not.toHaveBeenCalled();
    expect(failed.run).toMatchObject({
      status: "failed",
      error: expect.stringMatching(/almacenamiento|espacio/i),
    });
    expect(failed.excluded).toEqual([]);
    expect(failed.catalog).toBeUndefined();
    expect(failed.usage).toEqual([]);
  } finally {
    vi.restoreAllMocks();
    syncBuiltinESMExports();
  }
});

test("una carpeta incompatible con el montaje no se envía ni sustituye los recuentos", async () => {
  const { Effect } = await import("effect");
  const db = await import("../src/server/jobs/db");
  const index = await import("../src/server/effect/pipeline/index-clips");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { assemble, compile } = await import("../src/server/editorial/bounds");
  const name = "Otra carpeta";
  const dir = join(root, name);
  mkdirSync(dir);
  for (const n of ["01.png", "02.png", "03.png"])
    writeFileSync(join(dir, n), png);
  const { projectId } = db.command({
    action: "create",
    commandId: "incompatible",
    name,
    photos: true,
    mode: "fixture",
    folderId: db.sources().folders.find((f) => f.label === name)!.id,
    musicId: "walzer-tender",
    targetFrames: 90,
  });
  const p = db.claim(projectId)!;
  p.selectionSummary = { files: 2, distinct: 2, duplicates: 0, excluded: 0 };
  const photo = (id: string) => ({
    clipId: id,
    sourceHash: id,
    photo: true,
    frames: 120,
    hasAudio: false,
    proxyId: id + ".mp4",
    keyframeIds: ["a", "b", "c"],
    description: id,
    transcript: null,
    voice: null,
    laughter: null,
    emotionScore: null,
    visualQuality: null,
  });
  p.catalog = {
    version: 1,
    fps: 30,
    projectId,
    targetFrames: 90,
    clips: [photo("a"), photo("b")],
  };
  p.edl = compile(assemble(p.catalog), p.catalog, p.revision);
  expect(db.update(p, "succeeded")).toBe(true);
  db.command({
    action: "index",
    commandId: "otra",
    projectId,
    expectedRevision: 1,
  });
  const paid = vi.spyOn(index, "indexClips").mockImplementation((p, clips) =>
    Effect.succeed({
      clips: [...clips],
      errors: {},
      evidence: p.evidence ?? {},
    }),
  );
  try {
    await processJob(db.claim(projectId)!);
    const stopped = db.get(projectId);
    expect(stopped.run.status).toBe("failed");
    expect.soft(stopped.edl).toEqual(p.edl);
    expect(stopped.catalog).toEqual(p.catalog);
    expect.soft(stopped.selectionSummary).toEqual(p.selectionSummary);
    expect(paid).not.toHaveBeenCalled();
  } finally {
    vi.restoreAllMocks();
  }
});

function filmTransport() {
  const shot = (inFrame: number) => [
    { clipId: "c1", inFrame, outFrame: inFrame + 30, keepOriginalAudio: false },
  ];
  return vi.fn(async (_url: unknown, init: RequestInit) => {
    const prompt = JSON.parse(String(init.body)).contents[0].parts[0].text;
    const response = prompt.startsWith("Describe")
      ? { description: "Patrón", visualQuality: 0.8, emotionScore: 0.4 }
      : { opening: shot(0), middle: shot(30), closing: shot(60) };
    return Response.json({
      candidates: [
        {
          content: {
            role: "model",
            parts: [{ text: JSON.stringify(response) }],
          },
          finishReason: "STOP",
        },
      ],
      usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 },
    });
  });
}

test("el primer álbum se detiene antes de preparar medios y explica en qué disco liberar espacio", async () => {
  const db = await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { invoke } = await import("../src/server/agent/headless");
  const score = await import("../src/server/media/score");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-only");
  const name = "Álbum privado";
  const dir = join(root, name);
  mkdirSync(dir);
  writeFileSync(join(dir, "01.png"), png);
  const { projectId } = db.command({
    action: "create",
    commandId: "space-preflight",
    name,
    photos: true,
    mode: "automatic",
    consent: true,
    folderId: db.sources().folders.find((f) => f.label === name)!.id,
    musicId: "walzer-tender",
    targetFrames: 90,
  });
  const free = vi.spyOn(fs.promises, "statfs").mockResolvedValue({
    blocks: 10000n,
    bsize: 4096n,
    bavail: 1n,
  } as fs.BigIntStatsFs);
  syncBuiltinESMExports();
  const write = vi.spyOn(score, "writeScore");
  const send = filmTransport();
  vi.stubGlobal("fetch", send);
  try {
    await processJob(db.claim(projectId)!);
    const failed = db.get(projectId);
    expect(write).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(failed.run.error).toMatch(
      /4.096 bytes.*disco del proyecto.*Libera/s,
    );
    const status = await invoke(
      "project",
      { projectId },
      {
        write: false,
        allowExternal: false,
        labels: false,
        transcripts: false,
      },
    );
    expect(JSON.stringify(status)).toContain(failed.run.error);
    expect(JSON.stringify(status)).not.toContain(name);
    expect(readFileSync(join(dir, "01.png"))).toEqual(png);

    free.mockRejectedValue(Error("unavailable /private/volume"));
    db.command({
      action: "retry",
      projectId,
      expectedRevision: 1,
      runId: failed.run.id,
      commandId: "space-unknown",
    });
    await processJob(db.claim(projectId)!);
    expect(write).toHaveBeenCalledOnce();
    const recovered = db.get(projectId);
    expect(recovered.catalog?.clips).toHaveLength(1);
    expect(recovered.run.status, recovered.run.error).toBe("succeeded");
    expect(recovered.output?.frames).toBe(90);
    expect(recovered.run.space).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(2);

    // A missing publication receipt forces a new mix without deleting the approved film.
    const receipt = db.artifact(
      recovered,
      recovered.run.renderKey + ".export.json",
    );
    const held = join(sandbox, "published-export.json");
    const render = async () => {
      db.command({
        action: "render",
        commandId: crypto.randomUUID(),
        projectId,
        expectedRevision: 1,
      });
      await processJob(db.claim(projectId)!);
      return db.get(projectId);
    };
    free.mockResolvedValue({
      bsize: 4096n,
      blocks: 10000n,
      bavail: 0n,
    } as fs.BigIntStatsFs);
    fs.renameSync(receipt, held);
    const fresh = await render();
    expect(fresh.run.status).toBe("failed");
    expect(fresh.run.space).toEqual({
      purpose: "mix",
      neededBytes: 1152000,
      availableBytes: 0,
    });
    expect(fresh.output).toEqual(recovered.output);
    fs.renameSync(held, receipt);
    const reused = await render();
    expect(reused.run.status, reused.run.error).toBe("succeeded");
    expect(reused.run.reuse).toBe(true);
    expect(reused.output?.id).toBe(recovered.output?.id);
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    syncBuiltinESMExports();
  }
});

test("un nuevo montaje con una exportación anterior comprueba la mezcla antes de repetir un envío", async () => {
  const db = await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "test-only");
  const name = "Nueva selección";
  const dir = join(root, name);
  mkdirSync(dir);
  const photo = join(dir, "01.png");
  writeFileSync(photo, png);
  const { projectId } = db.command({
    action: "create",
    commandId: "film-before-reimport",
    name,
    photos: true,
    mode: "automatic",
    consent: true,
    folderId: db.sources().folders.find((f) => f.label === name)!.id,
    musicId: "walzer-tender",
    targetFrames: 90,
  });
  let available = 4096000n;
  vi.spyOn(fs.promises, "statfs").mockImplementation(
    async () =>
      ({
        blocks: 4096000n,
        bsize: 1n,
        bavail: available,
      }) as fs.BigIntStatsFs,
  );
  syncBuiltinESMExports();
  const send = filmTransport();
  vi.stubGlobal("fetch", send);
  try {
    await processJob(db.claim(projectId)!);
    const first = db.get(projectId);
    expect(first.run.status, first.run.error).toBe("succeeded");
    expect(first.output?.frames).toBe(90);
    expect(send).toHaveBeenCalledTimes(2);

    available = 4096n;
    db.command({
      action: "direct",
      commandId: "propose-only",
      projectId,
      expectedRevision: first.revision,
    });
    await processJob(db.claim(projectId)!);
    const proposal = db.get(projectId);
    expect(proposal.run.status, proposal.run.error).toBe("succeeded");
    expect(proposal.output).toEqual(first.output);
    expect(send).toHaveBeenCalledTimes(3);

    available = 4096000n;
    writeFileSync(
      photo,
      Buffer.concat([png, Buffer.from("new synthetic source")]),
    );
    db.command({
      action: "ingest",
      commandId: "replace-selection",
      projectId,
      expectedRevision: proposal.revision,
    });
    const replacement = db.claim(projectId)!;
    expect(replacement.edl).toBeUndefined();
    expect(replacement.output).toEqual(first.output);
    send.mockClear();
    send.mockImplementationOnce(async () => {
      available = 4096n;
      return Response.json(
        { error: { code: 503, message: "fixture" } },
        { status: 503 },
      );
    });
    await processJob(replacement);
    const failed = db.get(projectId);
    expect(failed.run.space).toEqual({
      purpose: "mix",
      neededBytes: 1152000,
      availableBytes: 4096,
    });
    expect(failed.run.status).toBe("failed");
    expect(failed.output).toEqual(first.output);
    expect(send).toHaveBeenCalledTimes(1);
    expect(failed.usage).toEqual(proposal.usage);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    syncBuiltinESMExports();
  }
});

test("una copia entre discos mide solo la copia pendiente y deja pasar un clon en el mismo disco", async () => {
  const { Effect } = await import("effect");
  const { MediaProbe } = await import("../src/server/effect/services");
  const { MediaProbeLive } = await import("../src/server/media/ingest");
  const db = await import("../src/server/jobs/db");
  const dir = join(root, "Volúmenes");
  mkdirSync(dir);
  writeFileSync(join(dir, "01.png"), png);
  const { projectId } = db.command({
    action: "create",
    commandId: "volumes",
    name: "Volúmenes",
    photos: true,
    folderId: db.sources().folders.find((f) => f.label === "Volúmenes")!.id,
    musicId: "walzer-tender",
    targetFrames: 90,
  });
  const project = db.get(projectId);
  mkdirSync(db.artifact(project, ""), { recursive: true });
  const tmp = mkdtempSync(join(db.folder(project), "staging-test-"));
  const ingest = () =>
    Effect.runPromise(
      Effect.gen(function* () {
        return yield* (yield* MediaProbe).ingest("01.png");
      }).pipe(Effect.provide(MediaProbeLive(project, dir, tmp))),
    );
  const copy = vi
    .spyOn(fs.promises, "copyFile")
    .mockRejectedValueOnce(
      Object.assign(Error("cross volume"), { code: "EXDEV" }),
    );
  const free = vi.spyOn(fs.promises, "statfs").mockResolvedValue({
    bsize: 1n,
    blocks: 10000n,
    bavail: BigInt(png.length - 1),
  } as fs.BigIntStatsFs);
  syncBuiltinESMExports();
  try {
    await expect(ingest()).rejects.toMatchObject({
      _tag: "StorageError",
      shortfall: {
        purpose: "original",
        availableBytes: png.length - 1,
        neededBytes: png.length,
      },
    });
    expect(free).toHaveBeenLastCalledWith(tmp, { bigint: true });
    expect(readdirSync(tmp)).toEqual([]);
    expect(readFileSync(join(dir, "01.png"))).toEqual(png);
    copy.mockImplementationOnce(async (source, destination) =>
      fs.copyFileSync(source, destination),
    );
    expect(await ingest()).toMatchObject({ photo: true, frames: 120 });
    expect(free).toHaveBeenCalledTimes(1);
  } finally {
    vi.restoreAllMocks();
    syncBuiltinESMExports();
  }
});

test("una pista importada que supera la mezcla solo exige una copia completa si no se puede clonar", async () => {
  const db = await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { execFileSync } = await import("node:child_process");
  const dir = join(root, "Con pista");
  mkdirSync(dir);
  writeFileSync(join(dir, "01.png"), png);
  const trackName = "Audio de prueba.wav";
  const track = join(root, trackName);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=f=240:r=48000:d=7",
    "-ac",
    "2",
    "-c:a",
    "pcm_s16le",
    track,
  ]);
  const original = readFileSync(track);
  const freeBytes = original.length - 1;
  expect(freeBytes).toBeGreaterThan(1152000);
  const { folders, music } = db.sources();
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "fixture-only");
  const { projectId } = db.command({
    action: "create",
    commandId: "track-shortfall",
    name: "Con pista",
    photos: true,
    mode: "automatic",
    consent: true,
    folderId: folders.find((f) => f.label === "Con pista")!.id,
    musicId: music.find((m) => m.label === trackName)!.id,
    targetFrames: 90,
  });
  const copy = vi
    .spyOn(fs.promises, "copyFile")
    .mockRejectedValueOnce(
      Object.assign(Error("cross volume"), { code: "EXDEV" }),
    );
  vi.spyOn(fs.promises, "statfs").mockResolvedValue({
    bsize: 1n,
    blocks: 3000000n,
    bavail: BigInt(freeBytes),
  } as fs.BigIntStatsFs);
  const stream = vi.spyOn(fs, "createWriteStream");
  syncBuiltinESMExports();
  const send = filmTransport();
  vi.stubGlobal("fetch", send);
  try {
    await processJob(db.claim(projectId)!);
    const failed = db.get(projectId);
    expect(failed.run.status).toBe("failed");
    expect(failed.run.space).toEqual({
      purpose: "score",
      neededBytes: original.length,
      availableBytes: freeBytes,
    });
    expect(stream).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(readdirSync(db.artifact(failed, ""))).toEqual([]);
    expect(readFileSync(track).equals(original)).toBe(true);

    // The same reported space can carry the project if the volume clones the track.
    copy.mockImplementationOnce(async (source, destination) =>
      fs.copyFileSync(source, destination),
    );
    db.command({
      action: "retry",
      projectId,
      commandId: "track-clone",
      runId: failed.run.id,
      expectedRevision: 1,
    });
    await processJob(db.claim(projectId)!);
    const recovered = db.get(projectId);
    expect(recovered.run.status, recovered.run.error).toBe("succeeded");
    expect(recovered.output?.frames).toBe(90);
    expect(
      readFileSync(db.artifact(recovered, recovered.grid!.musicHash)).equals(
        original,
      ),
    ).toBe(true);
    expect(send).toHaveBeenCalledTimes(2);
  } finally {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    syncBuiltinESMExports();
  }
});
