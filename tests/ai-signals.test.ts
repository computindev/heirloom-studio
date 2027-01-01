import fs, { type BigIntStatsFs } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { beforeAll, afterAll, afterEach, expect, test, vi } from "vitest";
import { Effect } from "effect";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import type { Project } from "../src/schemas/commands";
import type { Catalog } from "../src/schemas/contracts";

const tmp = mkdtempSync(join(tmpdir(), "hs-signals-"));
let db: typeof import("../src/server/jobs/db");
let indexClips: typeof import("../src/server/effect/pipeline/index-clips").indexClips;

beforeAll(async () => {
  vi.stubEnv("WORKSPACE_ROOT", join(tmp, "data"));
  vi.stubEnv("IMPORT_ROOT", join(tmp, "imports"));
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "mock-only");
  vi.stubEnv("VISION_MODEL", "mock");
  vi.stubEnv("AI_CONCURRENCY", "1");
  vi.stubEnv("TRANSCRIPTION_MODEL", "mock");
  vi.stubEnv("PRICES_PER_MILLION", '{"mock":{"input":1,"output":2}}');
  mkdirSync(join(tmp, "imports", "album"), { recursive: true });
  writeFileSync(join(tmp, "imports", "track.wav"), "fixture");
  db = await import("../src/server/jobs/db");
  ({ indexClips } = await import("../src/server/effect/pipeline/index-clips"));
});
afterEach(() => vi.unstubAllGlobals());
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(tmp, { recursive: true, force: true });
});

const vision = { description: "Patrón", visualQuality: 0.8, emotionScore: 0.4 };
const quiet = { transcript: [], voice: [], laughter: [] };
const usage = {
  promptTokenCount: 100,
  candidatesTokenCount: 20,
  thoughtsTokenCount: 10,
  totalTokenCount: 130,
};
function answer(value: unknown, usageMetadata: Partial<typeof usage> = usage) {
  return Response.json({
    candidates: [
      {
        content: { role: "model", parts: [{ text: JSON.stringify(value) }] },
        finishReason: "STOP",
      },
    ],
    usageMetadata,
  });
}

const frames = 90;
const bytesPerFrame = 1600 * 4;
function wav(active = false) {
  const b = Buffer.alloc(44 + frames * bytesPerFrame);
  b.write("RIFF");
  b.writeUInt32LE(b.length - 8, 4);
  b.write("WAVEfmt ", 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(2, 22);
  b.writeUInt32LE(48000, 24);
  b.writeUInt32LE(192000, 28);
  b.writeUInt16LE(4, 32);
  b.writeUInt16LE(16, 34);
  b.write("data", 36);
  b.writeUInt32LE(b.length - 44, 40);
  if (active) {
    // The downmixed thumbnail is zero even with this quiet stereo signal.
    b.writeInt16LE(1, 44 + 6 * bytesPerFrame);
    b.writeInt16LE(-1, 46 + 6 * bytesPerFrame);
  }
  return b;
}
type Clip = Catalog["clips"][number];
function fixture(source?: Buffer) {
  const { folders, music } = db.sources();
  const { projectId } = db.command({
    action: "create",
    commandId: crypto.randomUUID(),
    mode: "automatic",
    consent: true,
    name: "Test",
    folderId: folders[0].id,
    musicId: music[0].id,
    targetFrames: frames,
  });
  const p = db.claim(projectId)!;
  const clip: Clip = {
    clipId: "clip",
    sourceHash: "source",
    frames,
    hasAudio: !!source,
    photo: !source,
    proxyId: "clip.mp4",
    keyframeIds: ["a.jpg", "b.jpg", "c.jpg"],
    description: "Clip 1",
    transcript: null,
    voice: null,
    laughter: null,
    visualQuality: null,
    emotionScore: null,
  };
  p.usage = [];
  p.evidence = {
    clip: {
      provider: "local",
      sampleFrames: [13, 45, 76],
      levels: "0".repeat(30),
      sampling: "test",
      audioOffsetSamples: 0,
    },
  };
  mkdirSync(db.artifact(p, ""), { recursive: true });
  for (const id of clip.keyframeIds)
    writeFileSync(db.artifact(p, id), "fixture");
  if (source) writeFileSync(db.artifact(p, "clip.wav"), source);
  db.update(p);
  return {
    p,
    clip,
    submit: (action: "retry" | "cancel") =>
      db.command({
        action,
        runId: p.run.id,
        commandId: crypto.randomUUID(),
        projectId,
        expectedRevision: 1,
      }),
  };
}
const analyze = (p: Project, clip: Clip, retry = false) =>
  Effect.runPromise(indexClips(p, [clip], retry, () => {}));

test("si la cuota exige una espera larga se detiene el lote y se conservan los pendientes", async () => {
  const { p, clip } = fixture();
  const broken = Response.json(
    { error: { code: 429, status: "RESOURCE_EXHAUSTED", message: "retry" } },
    { status: 429, headers: { "retry-after": "86400" } },
  );
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(broken)
    .mockResolvedValueOnce(answer(vision));
  vi.stubGlobal("fetch", fetch);
  const clips = [clip, { ...clip, clipId: "another", sourceHash: "other" }];
  const first = await Effect.runPromise(
    indexClips(p, clips, false, () => {}),
    { signal: AbortSignal.timeout(3000) },
  );
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(first.errors.clip).toMatch(/Imagen.*límite/);
  expect(first.errors.another).toEqual(first.errors.clip);
  expect(db.get(p.id).usage).toEqual([]);
  p.indexErrors = first.errors;
  p.run.retryClipId = clip.clipId;
  const next = await Effect.runPromise(
    indexClips(p, first.clips, true, () => {}),
  );
  expect(Object.keys(next.errors)).toEqual(["another"]);
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("cancelar durante el audio evita el envío de imágenes y conserva el consumo al reanudar", async () => {
  const { p, clip, submit } = fixture(wav(true));
  const fetch = vi
    .fn()
    .mockImplementationOnce(async () => {
      submit("cancel");
      return answer(quiet);
    })
    .mockResolvedValueOnce(answer(vision));
  vi.stubGlobal("fetch", fetch);
  await analyze(p, clip);
  expect(fetch).toHaveBeenCalledTimes(1);
  const saved = db.get(p.id);
  expect(saved.run.status).toBe("cancelled");
  expect(saved.usage).toEqual([
    { stage: "audio", model: "mock", input: 100, output: 30, cost: 160 / 1e6 },
  ]);
  expect(
    JSON.parse(readFileSync(join(db.folder(p), "manifest.json"), "utf8")).usage,
  ).toEqual(saved.usage);
  expect(db.update(p, "succeeded")).toBe(false);
  submit("retry");
  const next = db.claim(p.id)!;
  expect((await analyze(next, clip)).errors).toEqual({});
  expect(db.update(next, "succeeded")).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(db.get(p.id).usage?.map((u) => u.stage)).toEqual(["audio", "vision"]);
});

test("un recibo tardío se suma a la edición actual y no restaura un intento vencido", () => {
  const { p, submit } = fixture(wav(true));
  submit("cancel");
  submit("retry");
  const next = db.claim(p.id)!;
  expect(db.canSendAi(p)).toBe(false);
  expect(db.canSendAi(next)).toBe(true);
  db.recordAiUsage(p, {
    stage: "audio",
    model: "mock",
    input: 50,
    output: 10,
    cost: null,
  });
  expect(db.update(next)).toBe(true);
  expect(db.get(p.id).run.id).toBe(next.run.id);
  expect(db.get(p.id).usage).toHaveLength(1);
});

test("el silencio digital no se transcribe ni se envía, pero se puede conservar la pista original", async () => {
  const { p, clip } = fixture(wav());
  const fetch = vi.fn().mockResolvedValueOnce(answer(vision));
  vi.stubGlobal("fetch", fetch);
  const result = await analyze(p, clip);
  expect(result.clips[0]).toMatchObject({
    ...quiet,
    hasAudio: true,
    ...vision,
  });
  expect(result.evidence.clip.audioModel).toMatch(/Silencio digital/);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(String(fetch.mock.calls[0][1].body)).not.toContain("audio/wav");
  expect(db.get(p.id).usage?.map((u) => u.stage)).toEqual(["vision"]);
});

test("un fallo de imagen conserva el audio medido y reintenta solo la imagen con caché válida", async () => {
  const { p, clip } = fixture(wav(true));
  const real = { inFrame: 6, outFrame: 9 },
    silent = { inFrame: 18, outFrame: 25 };
  const heard = {
    ...quiet,
    voice: [real],
    transcript: [{ ...real, text: "Palabra" }],
  };
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      answer({
        voice: [real, silent],
        laughter: [silent],
        transcript: [...heard.transcript, { ...silent, text: "Inventado" }],
      }),
    )
    .mockResolvedValueOnce(answer({ ...vision, description: "" }))
    .mockResolvedValueOnce(answer(vision));
  vi.stubGlobal("fetch", fetch);
  const first = await analyze(p, clip);
  expect(first.errors.clip).toMatch(/Imagen/);
  expect(first.clips[0]).toMatchObject(heard);
  expect(first.evidence.clip).toMatchObject({
    provider: "google",
    audioModel: "mock",
  });
  expect(first.evidence.clip.visionModel).toBeUndefined();
  expect(String(fetch.mock.calls[1][1].body)).not.toContain("Inventado");
  p.indexErrors = first.errors;
  p.evidence = first.evidence;
  p.run.retryClipId = clip.clipId;
  rmSync(db.artifact(p, "clip.wav"));
  rmSync(db.artifact(p, "b.jpg"));
  const missing = await analyze(p, first.clips[0], true);
  expect(missing.errors.clip).toMatch(/copia local/);
  expect(fetch).toHaveBeenCalledTimes(2);
  writeFileSync(db.artifact(p, "b.jpg"), "fixture");
  const final = await analyze(p, first.clips[0], true);
  expect(final.errors).toEqual({});
  expect(final.clips[0]).toMatchObject({ ...vision, ...heard });
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(db.get(p.id).usage?.map((u) => u.stage)).toEqual([
    "audio",
    "vision",
    "vision",
  ]);
});

test("una foto usa una sola muestra, exige evidencia en ella y no inventa el coste sin desglose", async () => {
  const { p, clip } = fixture();
  const photo = (n: number) => ({
    ...vision,
    moments: [{ kind: "sonrisa", inFrame: n, outFrame: n + 1 }],
  });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(answer(photo(13), { totalTokenCount: 130 }))
    .mockResolvedValueOnce(
      answer(photo(45), { promptTokenCount: 100, totalTokenCount: 130 }),
    );
  vi.stubGlobal("fetch", fetch);
  const first = await analyze(p, clip);
  expect(first.errors.clip).toMatch(/sin evidencia/);
  const parts = JSON.parse(String(fetch.mock.calls[0][1].body)).contents[0]
    .parts;
  expect(parts).toHaveLength(2);
  expect(parts[0].text).toContain("[[45],null]");
  expect(parts[1].inlineData).toBeDefined();
  const next = await analyze(p, clip);
  expect(next.errors).toEqual({});
  expect(next.clips[0].keyframeIds).toEqual(clip.keyframeIds);
  expect(db.get(p.id).usage).toMatchObject([
    { cost: null, total: 130, input: 0, output: 0 },
    { cost: null, total: 130, input: 100, output: 0 },
  ]);
  expect((await analyze(p, clip)).errors).toEqual({});
  expect(fetch).toHaveBeenCalledTimes(2);
});

test("el mismo MOV con otra pista usa la transcripción de la grabación elegida", async () => {
  const { p, clip } = fixture(wav(true));
  const words = (text: string) =>
    answer({ ...quiet, transcript: [{ inFrame: 6, outFrame: 9, text }] });
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(words("Primera"))
    .mockResolvedValueOnce(answer(vision))
    .mockResolvedValueOnce(words("Segunda"))
    .mockResolvedValueOnce(answer(vision));
  vi.stubGlobal("fetch", fetch);
  const other = { ...clip, clipId: "second" };
  const otherWav = wav(true);
  otherWav.writeInt16LE(10, 44 + 6 * bytesPerFrame);
  writeFileSync(db.artifact(p, "second.wav"), otherWav);
  p.evidence!.clip.audioStream = 2;
  p.evidence!.second = { ...p.evidence!.clip, audioStream: 1 };
  for (const c of [clip, other, clip, other]) {
    const result = await analyze(p, c);
    expect(result.errors).toEqual({});
    expect(result.clips[0].transcript?.[0].text).toBe(
      c === clip ? "Primera" : "Segunda",
    );
  }
  expect(fetch).toHaveBeenCalledTimes(4);
});

test("un 503 no repite el envío si la mezcla ya no cabe y un acierto de caché funciona sin espacio", async () => {
  const { p, clip } = fixture();
  const stats = (bavail: bigint) =>
    ({
      bsize: 4096n,
      blocks: 10000n,
      bavail,
    }) as BigIntStatsFs;
  const free = vi.spyOn(fs.promises, "statfs").mockResolvedValue(stats(1000n));
  syncBuiltinESMExports();
  const send = vi
    .fn()
    .mockImplementationOnce(() => {
      free.mockResolvedValue(stats(1n));
      return Response.json(
        { error: { code: 503, message: "fixture" } },
        { status: 503 },
      );
    })
    .mockResolvedValueOnce(answer(vision));
  vi.stubGlobal("fetch", send);
  try {
    await expect(analyze(p, clip)).rejects.toMatchObject({
      _tag: "StorageError",
      shortfall: { purpose: "mix", neededBytes: 1152000, availableBytes: 4096 },
    });
    expect(send).toHaveBeenCalledTimes(1);
    expect(db.get(p.id).usage).toEqual([]);
    free.mockResolvedValue(stats(1000n));
    expect((await analyze(p, clip)).errors).toEqual({});
    free.mockResolvedValue(stats(0n));
    expect((await analyze(p, clip)).errors).toEqual({});
    expect(send).toHaveBeenCalledTimes(2);
    expect(db.get(p.id).usage).toHaveLength(1);
  } finally {
    free.mockRestore();
    syncBuiltinESMExports();
  }
});

test("si el disco se llena al serializar la muestra se conserva el error local sin enviar ni reintentar", async () => {
  const { p, clip } = fixture();
  let available = 4096000n;
  const free = vi.spyOn(fs.promises, "statfs").mockImplementation(
    async () =>
      ({
        bsize: 1n,
        blocks: 4096000n,
        bavail: available,
      }) as BigIntStatsFs,
  );
  syncBuiltinESMExports();
  const send = vi.fn().mockResolvedValueOnce(answer(vision));
  vi.stubGlobal("fetch", send);
  let serializations = 0;
  const stringify = JSON.stringify;
  const serialization = vi
    .spyOn(JSON, "stringify")
    .mockImplementation((...args) => {
      const json = stringify(...args);
      if (
        args[0]?.contents?.[0]?.parts?.some(
          (part: { inlineData?: unknown }) => part.inlineData,
        )
      ) {
        serializations++;
        available = 4096n;
      }
      return json;
    });
  try {
    await expect(analyze(p, clip)).rejects.toMatchObject({
      _tag: "StorageError",
      shortfall: { purpose: "mix", neededBytes: 1152000, availableBytes: 4096 },
    });
    expect(serializations).toBe(1);
    expect(send).not.toHaveBeenCalled();
    expect(db.get(p.id).usage).toEqual([]);
  } finally {
    serialization.mockRestore();
    free.mockRestore();
    syncBuiltinESMExports();
  }
});

test.each(["otros pendientes", "metraje insuficiente"])(
  "un reintento sin exportación solo necesita espacio para el resultado · %s",
  async (caseName) => {
    const { p, clip } = fixture();
    const free = vi.spyOn(fs.promises, "statfs").mockResolvedValue({
      bsize: 4096n,
      blocks: 10000n,
      bavail: 0n,
    } as BigIntStatsFs);
    syncBuiltinESMExports();
    const send = vi.fn().mockResolvedValueOnce(answer(vision));
    vi.stubGlobal("fetch", send);
    p.indexErrors = { clip: "pendiente" };
    if (caseName === "otros pendientes") p.indexErrors.other = "pendiente";
    else {
      p.targetFrames = frames + 1;
      p.catalog = {
        version: 1,
        fps: 30,
        projectId: p.id,
        targetFrames: p.targetFrames,
        clips: [clip],
      };
    }
    p.run.retryClipId = "clip";
    try {
      await expect(analyze(p, clip, true)).rejects.toMatchObject({
        _tag: "StorageError",
        shortfall: { purpose: "result", availableBytes: 0 },
      });
      expect(send).not.toHaveBeenCalled();
      free.mockResolvedValue({
        bsize: 4096n,
        blocks: 10000n,
        bavail: 1n,
      } as BigIntStatsFs);
      const retried = await analyze(p, clip, true);
      expect(retried.errors).toEqual(
        caseName === "otros pendientes" ? { other: "pendiente" } : {},
      );
      expect(send).toHaveBeenCalledOnce();
    } finally {
      free.mockRestore();
      syncBuiltinESMExports();
    }
  },
);
