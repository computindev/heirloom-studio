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
