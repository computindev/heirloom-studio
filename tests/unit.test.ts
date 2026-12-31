import { test, expect } from "vitest";
import { Schema as S } from "effect";
import { Catalog, Draft, Edl } from "../src/schemas/contracts";
import { assemble, compile, edit } from "../src/server/editorial/bounds";
import { ducking, gain } from "../src/server/render/ffmpeg";
import { readdirSync, readFileSync } from "node:fs";
const clips = ["A", "B"].map((clipId) => ({
  clipId,
  sourceHash: clipId,
  frames: 120,
  hasAudio: clipId === "B",
  proxyId: "p",
  keyframeIds: ["1", "2", "3"],
  description: "",
  transcript: null,
  voice: null,
  laughter: null,
  emotionScore: null,
  visualQuality: null,
}));
const cat = S.decodeUnknownSync(Catalog)({
  version: 1,
  projectId: "x",
  fps: 30,
  targetFrames: 180,
  clips,
});
const draft = assemble(cat);
const e = compile(draft, cat, 1);
test("seis segundos y tres actos", () => {
  expect(e.durationFrames).toBe(180);
  expect(e.acts.flat().map((c) => c.clipId)).toEqual(["A", "B", "A"]);
  expect(() =>
    S.decodeUnknownSync(Draft)({ acts: [[], ...draft.acts.slice(1)] }),
  ).toThrow();
  expect(() =>
    S.decodeUnknownSync(Draft, { onExcessProperty: "error" })({
      ...draft,
      extra: true,
    }),
  ).toThrow();
});
test.each([
  { inFrame: -1 },
  { outFrame: 0 },
  { outFrame: 14 },
  { outFrame: 121 },
  { outFrame: 61 },
  { clipId: "missing" },
  { outFrame: 2.2 },
  { keepOriginalAudio: true },
])("validateClipBounds %j", (patch) => {
  const bad = structuredClone(draft);
  Object.assign(bad.acts[0][0], patch);
  expect(() => compile(bad, cat, 1)).toThrow();
});
test("ganancia y señal audible", () => {
  expect(gain).toBeCloseTo(0.199526, 6);
  expect(ducking(e, [false, true, false])).toEqual([{ start: 60, end: 120 }]);
  expect(ducking(e, [])).toEqual([]);
});
test("un recorte conserva el original y cambia la revisión", () => {
  const next = edit(e, cat, {
    action: "edit",
    projectId: "x",
    commandId: "y",
    expectedRevision: 1,
    cutId: "0-0",
    change: { op: "shorten", frames: 15 },
  });
  expect(next.durationFrames).toBe(165);
  expect(next.revision).toBe(2);
  expect(e.durationFrames).toBe(180);
});
test("frontera React y Effect", () => {
  for (const file of readdirSync("src", {
    recursive: true,
    encoding: "utf8",
  }).filter((x) => x.endsWith(".tsx"))) {
    expect(readFileSync("src/" + file, "utf8")).not.toMatch(
      /from ['"](effect|node:)/,
    );
  }
});
import { detect } from "../src/server/media/rhythm";
import { snapToBeat } from "../src/server/editorial/direct";
test("silencio y pulsos medidos a 100 BPM", () => {
  const pcm = Buffer.alloc(800 * 320);
  expect(detect(pcm, "m").method).toBe("none");
  for (let i = 10; i < 800; i += 60) pcm.fill(60, i * 320, (i + 1) * 320);
  const grid = detect(pcm, "m");
  expect(grid.method).toBe("estimated");
  expect(grid.beats.slice(0, 4)).toEqual([3, 21, 39, 57]);
});
test("el pulso anterior gana el empate sin deriva y se respetan bloqueos", () => {
  const grid = {
    musicHash: "x",
    method: "manual" as const,
    beats: [58, 62],
    onsets: [],
    confidence: null,
  };
  const draft = structuredClone(e);
  const b = draft.acts[1][0];
  Object.assign(b, { inFrame: 10, outFrame: 70 });
  for (const cut of draft.acts.flat()) Object.assign(cut, { locked: false });
  const snapped = snapToBeat(draft, grid, cat);
  expect(snapped.edl.acts[0][0].outFrame).toBe(58);
  expect(snapped.edl.durationFrames).toBe(180);
  expect(snapToBeat(e, grid, cat).edl.acts).toEqual(e.acts);
});

import {
  visualChanges,
  representativeFrames,
} from "../src/server/media/visual";
import { costUsd } from "../src/server/effect/services/config";
import { hash } from "../src/server/editorial/bounds";
test("muestreo RGB a 4 Hz detecta el corte, conserva cobertura y rechaza frames parciales", () => {
  const black = Buffer.alloc(32 * 18 * 3 * 4);
  const white = Buffer.alloc(black.length, 255);
  const rgb = Buffer.concat([black, white, black]);
  expect(visualChanges(rgb)).toEqual([
    { frame: 30, score: 1 },
    { frame: 60, score: 1 },
  ]);
  expect(visualChanges(black)).toEqual([]);
  expect(representativeFrames(rgb, 90)).toEqual([13, 33, 45, 63, 76]);
  expect(() => visualChanges(black.subarray(1))).toThrow();
});
test("sin precio no atribuye coste cero", () =>
  expect(costUsd("inventado", 1, 1)).toBeNull());
test("el ajuste no atraviesa frases aunque falte el indicador de voz", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      clips[0],
      { ...clips[1], transcript: [{ inFrame: 0, outFrame: 12, text: "Hola" }] },
    ],
  });
  const draft = structuredClone(e);
  Object.assign(draft, { catalogHash: hash(catalog) });
  for (const cut of draft.acts.flat()) Object.assign(cut, { locked: false });
  Object.assign(draft.acts[1][0], { inFrame: 10, outFrame: 70 });
  const grid = {
    musicHash: "m",
    method: "manual" as const,
    confidence: null,
    onsets: [],
    beats: [58],
  };
  const result = snapToBeat(draft, grid, catalog);
  expect(result.changes[0]).toMatchObject({
    actual: 60,
    reason: "Frase protegida",
  });
  expect(() =>
    snapToBeat(draft, { ...grid, beats: [60, 60] }, catalog),
  ).toThrow();
});
test("las ventanas contiguas comparten una sola atenuación, sin deriva", () => {
  const acts = Array.from({ length: 3 }, () =>
    Array.from({ length: 30 }, () => ({ ...e.acts[1][0], outFrame: 17 })),
  );
  const plan = S.decodeUnknownSync(Edl)({ ...e, acts, durationFrames: 1530 });
  expect(ducking(plan, Array(90).fill(true))).toEqual([
    { start: 0, end: 1530 },
  ]);
});

import {
  storyDraft,
  protectSound,
  suggestScene,
} from "../src/server/editorial/story";
test("el director local evita duplicados visuales y mantiene tres actos", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: ["a", "b", "c", "d"].map((id, i) => ({
      ...clips[0],
      clipId: id,
      signature: i === 1 ? "a" : id,
      focusFrame: 65,
      motion: i * 0.3,
    })),
  });
  const story = compile(storyDraft(catalog, "intimate"), catalog, 1, false);
  expect(story.acts.flat().map((c) => c.clipId)).not.toContain("b");
  expect(story.durationFrames).toBe(180);
  expect(story.acts.every((a) => a.length === 1)).toBe(true);
});
test("la instrucción propone una escena con risa sin editar las demás", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      ...clips,
      { ...clips[1], clipId: "R", laughter: [{ inFrame: 50, outFrame: 69 }] },
    ],
  });
  const before = compile(draft, catalog, 1, false);
  const after = suggestScene(before, catalog, "0-0", "Busca una risa");
  expect(after.acts[0][0]).toMatchObject({
    clipId: "R",
    keepOriginalAudio: true,
    locked: true,
  });
  expect(after.acts.slice(1)).toEqual(before.acts.slice(1));
  expect(after.durationFrames).toEqual(before.durationFrames);
  expect(before.revision).toBe(1);
  expect(() => suggestScene(before, catalog, "0-0", "Un abrazo")).toThrow(
    "No hay",
  );
  expect(() => suggestScene(before, catalog, "0-0", "xyz")).toThrow("Prueba");
});
test("las propuestas de IA protegen conversaciones y risas", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [clips[0], { ...clips[1], voice: [{ inFrame: 20, outFrame: 36 }] }],
  });
  const raw = compile(
    {
      acts: draft.acts.map((a) =>
        a.map((x) => ({ ...x, keepOriginalAudio: false })),
      ),
    },
    catalog,
    1,
    false,
  );
  expect(protectSound(raw, catalog).acts[1][0].keepOriginalAudio).toBe(true);
});

import { ideas, move, similar, clean } from "../src/arrange";
import type { Project } from "../src/schemas/commands";
test("tres propuestas locales con inicio y cierre respaldados por el catálogo", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    targetFrames: 450,
    clips: Array.from({ length: 12 }, (_, i) => ({
      ...clips[1],
      frames: 150,
      clipId: "t" + i,
      description:
        i === 1 ? "paisaje de playa" : i === 10 ? "atardecer" : "toma " + i,
      motion: i / 12,
      moments: i === 4 ? [{ kind: "abrazo", inFrame: 60, outFrame: 72 }] : [],
    })),
  });
  const edl = compile(assemble(catalog), catalog, 1);
  const p = { catalog, edl } as Project;
  const phrase =
    "Empieza con paisaje de playa, luego un abrazo y termina al atardecer";
  const options = ideas(p, phrase);
  expect(options).toHaveLength(3);
  expect(ideas(p, phrase)).toEqual(options);
  for (const option of options) {
    expect(option.missing).toEqual([]);
    expect(option.acts[0][0].clipId).toBe("t1");
    expect(
      option.acts[1].some(
        (c) => c.clipId === "t4" && c.inFrame <= 60 && c.outFrame >= 72,
      ),
    ).toBe(true);
    expect(option.acts[2].at(-1)?.clipId).toBe("t10");
    expect(compile(option, catalog, 2).durationFrames).toBe(450);
  }
  expect(ideas(p, "Termina con una sonrisa")[0].missing).toContain("sonrisa");
  expect(move(move(clean(edl), 0, 5), 5, 0)).toEqual(clean(edl));
});
test("alternativas válidas con duraciones desiguales, incluso sin margen", () => {
  for (const frames of [
    [45],
    [75, 46],
    [46, 50, 600, 45],
    [62, 100, 73, 45, 46, 45, 300],
  ]) {
    for (const targetFrames of [
      45,
      77,
      150,
      370,
      frames.reduce((a, b) => a + b),
    ]) {
      if (targetFrames > frames.reduce((a, b) => a + b)) continue;
      const catalog = S.decodeUnknownSync(Catalog)({
        ...cat,
        targetFrames,
        clips: frames.map((length, i) => ({
          ...clips[0],
          clipId: "x" + i,
          frames: length,
        })),
      });
      const edl = compile(assemble(catalog), catalog, 1);
      const options = ideas({ catalog, edl } as Project);
      expect(options.length).toBeGreaterThan(0);
      for (const d of options)
        expect(compile(d, catalog, 1).durationFrames).toBe(targetFrames);
    }
  }
  expect(
    similar(
      { ...clips[0], signature: "01".repeat(108) },
      { ...clips[0], signature: "01".repeat(80) + "02".repeat(28) },
    ),
  ).toBe(true);
});
test("una sonrisa no requiere risa y el audio solicitado se respeta con dos fuentes", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: clips.map((c) => ({
      ...c,
      moments: [{ kind: "sonrisa", inFrame: 70, outFrame: 75 }],
    })),
  });
  const edl = compile(assemble(catalog), catalog, 1);
  const small = { catalog, edl } as Project;
  expect(edl.acts.flat().some((c) => c.keepOriginalAudio)).toBe(true);
  const picks = ideas(small, "Solo música, sin audio. Termina con una sonrisa");
  expect(picks[0].missing).toEqual([]);
  for (const pick of picks) {
    expect(pick.missing).not.toContain("risa");
    expect(pick.acts.flat().every((c) => !c.keepOriginalAudio)).toBe(true);
  }
});

import { paceWeights, shotLength } from "../src/pacing";
import { scores } from "../src/scores";
import { compose, writeScore } from "../src/server/media/score";
test("un inicio legible, movimiento breve y un cierre sostenido conservan la duración", () => {
  const shots = [
    { frames: 120 },
    { frames: 120, motion: 0.95 },
    { frames: 120, photo: true },
    { frames: 120 },
  ];
  const weights = paceWeights(shots, 0);
  let left = 330;
  const lengths = shots.map((_, i) => {
    const { length } = shotLength(left, i, weights, shots);
    left -= length;
    return length;
  });
  expect(left).toBe(0);
  expect(lengths[1]).toBeLessThan(lengths[0]);
  expect(lengths[1]).toBeLessThan(lengths[2]);
  expect(lengths[3]).toBeGreaterThan(lengths[0]);
});
test("Walzer compone tres temas locales sin muestras y entrega PCM exacto para cada duración", async () => {
  const fs = await import("node:fs/promises"),
    os = await import("node:os"),
    path = await import("node:path");
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "studio-audio-"));
  const play = new AbortController();
  try {
    const seen = new Set<string>();
    for (const mood of scores) {
      const { score } = compose(mood, 457);
      expect(score.seconds).toBeCloseTo(457 / 30, 6);
      expect(Object.keys(score.assets ?? {})).toEqual([]);
      expect(compose(mood, 18000).score.seconds).toBeCloseTo(600);
      const wav = path.join(dir, mood.id);
      await writeScore(mood, 95, wav, play.signal);
      const data = await fs.readFile(wav);
      expect(data.length).toBe(44 + 95 * 1600 * 4);
      expect(data.readUInt32LE(24)).toBe(48000);
      expect(data.readUInt32LE(data.length - 4)).toBe(0);
      const samples = new Int16Array(
        data.buffer,
        data.byteOffset + 44,
        (data.length - 44) / 2,
      );
      expect(samples.some((n) => Math.abs(n) > 1500)).toBe(true);
      expect(samples.some((n) => Math.abs(n) >= 32767)).toBe(false);
      seen.add(data.subarray(44, 2048).toString("hex"));
    }
    expect(seen.size).toBe(3);
    play.abort();
    await expect(
      writeScore(scores[0], 60, path.join(dir, "stop"), play.signal),
    ).rejects.toThrow();
  } finally {
    await fs.rm(dir, { force: true, recursive: true });
  }
});

test("la crónica recorre todo el álbum aunque el montaje sea corto", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...cat,
    targetFrames: 360,
    clips: Array.from({ length: 31 }, (_, i) => ({
      ...clips[0],
      photo: true,
      clipId: "foto-" + i,
    })),
  });
  const edl = compile(storyDraft(album, "classic"), album, 1);
  expect(edl.acts.flat().map((c) => c.clipId)).toEqual([
    "foto-0",
    "foto-10",
    "foto-20",
    "foto-30",
  ]);
  expect(edl.durationFrames).toBe(360);
});
