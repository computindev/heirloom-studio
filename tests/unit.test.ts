import { test, expect, vi } from "vitest";
import { Schema as S } from "effect";
import { Catalog, Draft, Edl } from "../src/schemas/contracts";
import { assemble, compile, edit } from "../src/server/editorial/bounds";
import { ducking, gain } from "../src/server/render/ffmpeg";
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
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
// Explicit A–B–A fixture for tests of handles, audio and reused sources.
// The automatic chronicle must never infer this pattern from a duration.
const draft = {
  acts: ["A", "B", "A"].map((clipId, i) => [
    {
      clipId,
      inFrame: i === 2 ? 60 : 0,
      outFrame: i === 2 ? 120 : 60,
      keepOriginalAudio: clipId === "B",
    },
  ]),
};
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
test("short-album recipes keep the saved or pending video passage and its mix together", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    targetFrames: 600,
    clips: [
      { ...clips[0], frames: 710 },
      { ...clips[1], frames: 710, voice: [{ inFrame: 130, outFrame: 230 }] },
    ],
  });
  const cuts = [0, 200, 400].map((inFrame) => ({
    clipId: "B",
    inFrame,
    outFrame: inFrame + 200,
    keepOriginalAudio: true,
  }));
  const acts = cuts.map((c) => [c]);
  const edl = compile({ acts }, catalog, 1);
  const project = { catalog, edl } as Project;
  expect(ideas(project).map((option) => option.acts)).toEqual([acts]);
  expect(ideas(project, "solo música").map((option) => option.acts)).toEqual([
    cuts.map((cut) => [{ ...cut, keepOriginalAudio: false, muteMusic: false }]),
  ]);

  const pending = [
    [{ ...cuts[0], inFrame: 100, outFrame: 300, muteMusic: true }],
    [
      {
        ...cuts[1],
        inFrame: 300,
        outFrame: 480,
        originalReduction: 6 as const,
      },
    ],
    [{ ...cuts[2], clipId: "A", keepOriginalAudio: false }],
  ];
  const snapshot = structuredClone(pending);
  const variants = ideas(project, "", { acts: pending });
  expect(variants.map((variant) => variant.acts)).toEqual([
    pending,
    [pending[2], pending[0], pending[1]],
  ]);
  for (const variant of variants)
    expect(compile(variant, catalog, 2).durationFrames).toBe(580);
  expect(pending).toEqual(snapshot);
});

test("a protected selection moves with its whole video passage in saved and pending recipes", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    targetFrames: 180,
    clips: [
      { ...clips[0], photo: true },
      { ...clips[1], frames: 240 },
    ],
  });
  const lead = {
    clipId: "B",
    inFrame: 30,
    outFrame: 90,
    keepOriginalAudio: false,
  };
  const voice = {
    ...lead,
    inFrame: 90,
    outFrame: 150,
    keepOriginalAudio: true,
    muteMusic: true,
    originalReduction: 6 as const,
    cutawayPhotoId: "A",
  };
  const still = { ...lead, clipId: "A" };
  const acts = [[lead], [voice], [still]];
  const edl = compile({ acts }, catalog, 1);
  const keptMoment = { ...voice, sourceHash: clips[1].sourceHash };
  const saved = { catalog, edl: { ...edl, keptMoment } } as Project;
  const pending = { catalog, edl: compile(draft, catalog, 1) } as Project;
  for (const variants of [
    ideas(saved, "solo música"),
    ideas(pending, "solo música", { acts, keptMoment }),
  ]) {
    expect(variants.map((v) => v.acts)).toEqual([
      [[still], [lead], [voice]],
      acts,
    ]);
    for (const option of variants)
      expect(option.missing).toContain(
        "cambio de sonido · se conserva la mezcla de cada toma",
      );
  }
});

test("recipes can reorder disjoint excerpts and adjacent holds of a repeated photograph", () => {
  for (const photo of [false, true]) {
    const catalog = S.decodeUnknownSync(Catalog)({
      ...cat,
      clips: [{ ...clips[0], frames: 300, photo }],
    });
    const span = photo ? 60 : 80;
    const acts = [0, 1, 2].map((i) => [
      {
        clipId: "A",
        inFrame: span * i,
        outFrame: span * i + 60,
        keepOriginalAudio: false,
      },
    ]);
    const edl = compile({ acts }, catalog, 1);
    const variants = ideas({ catalog, edl } as Project);
    expect(variants.map((v) => v.acts.flat().map((c) => c.inFrame))).toEqual([
      [0, span, 2 * span],
      [2 * span, span, 0],
      [span, 2 * span, 0],
    ]);
    for (const v of variants)
      expect(compile(v, catalog, 2).durationFrames).toBe(180);
  }
});

test("una sonrisa no requiere risa y el audio solicitado se respeta con dos fuentes", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: clips.map((c) => ({
      ...c,
      moments: [{ kind: "sonrisa", inFrame: 70, outFrame: 75 }],
    })),
  });
  const edl = compile(draft, catalog, 1);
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

import { albumLength } from "../src/album";
import { review, roll, slip, handles, shiftRecording } from "../src/cutting";
import {
  edgeFades,
  ambientEdge,
  ambienceReduction,
} from "../src/server/render/ffmpeg";
import { attenuation } from "../src/mix";
test("una selección mixta propone tiempo conservador y admite códecs sin metadatos", () => {
  expect(albumLength(3, [])).toBe(9);
  expect(albumLength(2, [4, 4])).toBe(13.6);
  expect(albumLength(0, [1, null, 1.7])).toBe(3);
  expect(albumLength(200, [10])).toBe(60);
});
test("el ajuste fino respeta cada tramo vecino, la duración y los límites del original", () => {
  const acts = clean(e);
  expect(handles(acts.flat(), 0, 120)).toEqual({ before: 0, after: 0 });
  expect(slip(acts, 0, 1, 120)).toBe(acts);
  expect(roll(acts, 0, 1, 120)).toBe(acts);
  const moved = slip(acts, 1, 10, 120);
  const adjusted = roll(moved, 0, -5, 120);
  expect(adjusted[0][0].outFrame).toBe(55);
  expect(adjusted[1][0].inFrame).toBe(5);
  expect(compile({ acts: adjusted }, cat, 2).durationFrames).toBe(180);
  expect(roll(moved, 0, -11, 120)).toBe(moved);
  expect(slip(acts, 1, 0.5, 120)).toBe(acts);
  expect(acts).toEqual(clean(e));
});
test("la revisión propone completar una risa truncada y no mueve frases enteras al pulso", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      clips[0],
      { ...clips[1], laughter: [{ inFrame: 50, outFrame: 72 }] },
    ],
  });
  const acts = clean(e);
  const project = { catalog, mode: "automatic" } as Project;
  const [tip] = review(project, acts);
  expect(tip.title).toMatch(/Completar/);
  expect(tip.acts[1][0].outFrame).toBeGreaterThanOrEqual(72);
  expect(tip.acts[1][0].keepOriginalAudio).toBe(true);
  expect(compile({ acts: tip.acts }, catalog, 2).durationFrames).toBe(180);
  expect(review({ ...project, mode: "fixture" }, acts)).toHaveLength(0);
  const protectedTake = slip(acts, 1, 12, 120);
  protectedTake[1][0] = { ...protectedTake[1][0], keepOriginalAudio: false };
  const tips = review(
    {
      ...project,
      grid: {
        musicHash: "t",
        beats: [118],
        onsets: [],
        confidence: 1,
        method: "manual",
      },
    },
    protectedTake,
  );
  expect(tips.map((x) => x.title)).toEqual(["Recuperar el sonido original"]);
});
test("the editing room keeps a continuous archival recording in order and still flags repeated photographs", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const { Workbench } = await import("../src/workbench");
  const { archivalSilence } = await import("../src/archival-silence");
  const { keepShot } = await import("../src/kept-moment");
  function room({ photo = false, protectedShot = false, gap = 0 } = {}) {
    const length = photo ? 30 : 200;
    const catalog = S.decodeUnknownSync(Catalog)({
      ...cat,
      targetFrames: 3 * length,
      clips: [
        { ...clips[0], frames: 3 * length + gap, signature: "abc", photo },
        { ...clips[1], frames: 3 * length, hasAudio: false, signature: "def" },
      ],
    });
    const acts = [0, 1, 2].map((i) => [
      {
        clipId: clips[0].clipId,
        inFrame: i * length + (i ? gap : 0),
        outFrame: (i + 1) * length + (i ? gap : 0),
        keepOriginalAudio: false,
      },
    ]);
    const edl = compile({ acts }, catalog, 1);
    const p: Project = {
      id: "silent",
      name: "Archivo",
      folderId: "f",
      musicId: archivalSilence,
      revision: 1,
      updated: 0,
      targetFrames: 3 * length,
      excluded: [],
      run: { id: "job", stage: "Listo", status: "succeeded", progress: 100 },
      mode: "manual",
      localOnly: true,
      catalog,
      edl: {
        ...edl,
        ...(protectedShot ? { keptMoment: keepShot(acts[0][0], catalog) } : {}),
      },
    };
    return renderToStaticMarkup(
      createElement(Workbench, { p, save() {}, dirty() {}, disabled: false }),
    );
  }
  const video = room();
  expect(video).toContain(
    "Los tres actos siguen el orden de la grabación original.",
  );
  expect(video).not.toContain("Hay tomas consecutivas parecidas.");
  expect(video).not.toContain("Variar dos planos parecidos");
  expect(video).not.toContain("Pocas fuentes.");
  expect(video).not.toMatch(/<b>(Recuerdos|Cerca|En movimiento)<\/b>/);
  expect(video).toContain(
    "No hay otro orden que mantenga la grabación continua.",
  );
  expect(video).toContain(
    "Conserva los fotogramas de esta toma al probar otros montajes.",
  );
  expect(room({ protectedShot: true })).toContain(
    "La toma 1 conserva sus fotogramas en otros montajes.",
  );
  expect(room({ photo: true })).toContain("Hay tomas consecutivas parecidas.");
  expect(room({ gap: 30 })).toContain("Hay tomas consecutivas parecidas.");
});

test("evita una repetición con una fuente sin usar sin borrar el sonido ni cambiar el resto", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      ...clips.map((c) => ({ ...c, signature: "abc" })),
      { ...clips[0], clipId: "C", signature: "def" },
    ],
  });
  const acts = clean(e);
  const tips = review({ catalog } as Project, acts);
  expect(tips).toHaveLength(1);
  expect(tips[0].at).toBe(2);
  expect(tips[0].acts[2][0].clipId).toBe("C");
  expect(compile({ acts: tips[0].acts }, catalog, 2).durationFrames).toBe(180);
});
test("un corte continuo no atenúa la voz en la unión", () => {
  const one = e.acts[1][0];
  const both = [one, { ...one, inFrame: 60, outFrame: 120 }];
  expect(edgeFades(both, 0)).toContain("t=in");
  expect(edgeFades(both, 0)).not.toContain("t=out");
  expect(edgeFades(both, 1)).not.toContain("t=in");
  expect(edgeFades(both, 1)).toContain("t=out");
  expect(attenuation(0)).toBe(1);
  expect(attenuation(20)).toBeCloseTo(0.1);
});

import { recover } from "../src/draft";
test("un borrador corrupto, solapado o de otra revisión no se ofrece para recuperar", () => {
  const p = { revision: 1, catalog: cat, edl: e } as Project;
  const base = {
    revision: 1,
    catalogHash: e.catalogHash,
    acts: clean(e),
    finish: { title: "Luz", credit: "", color: "natural", dissolve: false },
  };
  expect(recover(p, JSON.stringify(base))?.finish.title).toBe("Luz");
  expect(recover(p, "{")).toBeUndefined();
  expect(recover({ ...p, revision: 2 }, JSON.stringify(base))).toBeUndefined();
  expect(
    recover(p, JSON.stringify({ ...base, catalogHash: "otro" })),
  ).toBeUndefined();
  base.acts[2][0] = base.acts[0][0];
  expect(recover(p, JSON.stringify(base))).toBeUndefined();
});

import { envelope } from "../src/server/media/envelope";
test("la envolvente ignora silencio y picos aislados sin atribuir voz al ambiente", () => {
  const pcm = Buffer.alloc(12000);
  expect(envelope(pcm)).toBe("0000000000");
  pcm.writeInt16LE(32000, 12);
  const acts = clean(e);
  acts[1][0] = { ...acts[1][0], keepOriginalAudio: false };
  const p = {
    catalog: cat,
    evidence: { B: { levels: envelope(pcm) } },
  } as unknown as Project;
  expect(review(p, acts)).toHaveLength(0);
  for (let i = 0; i < pcm.length; i += 2) pcm.writeInt16LE(2700, i);
  p.evidence!.B.levels = envelope(pcm);
  const tips = review(p, acts);
  expect(tips.map((t) => t.title)).toEqual(["Escuchar el ambiente"]);
  expect(tips[0].acts[1][0].keepOriginalAudio).toBe(true);
  expect(acts[1][0].keepOriginalAudio).toBe(false);
});

import {
  mixPasses,
  mixTrim,
  nextRecordingTrim,
} from "../src/server/render/ffmpeg";
test("un ajuste de la voz puede pasar el pico de AAC con menos ganancia en el mismo máster", () => {
  expect(nextRecordingTrim({ level: -15.14, peak: -1.32 })).toBe(0.23);
  expect(nextRecordingTrim({ level: -14.8, peak: -0.91 })).toBeCloseTo(
    -0.145,
    1,
  );
  const first = { level: -15.17, peak: -1.87 };
  const raised = nextRecordingTrim(first);
  expect(raised).toBe(0.37);
  expect(
    nextRecordingTrim(first, { trim: raised!, level: -14.81, peak: -0.91 }),
  ).toBe(0.27);
  expect(
    nextRecordingTrim(first, { trim: raised!, level: -14.81, peak: -1.05 }),
  ).toBeUndefined();
  expect(
    nextRecordingTrim(first, { trim: raised!, level: -15.02, peak: -1.44 }),
  ).toBeUndefined();
  expect(nextRecordingTrim({ level: -15.61, peak: -10 })).toBeUndefined();
  expect(nextRecordingTrim({ level: -14.5, peak: -Infinity })).toBeUndefined();
  expect(
    nextRecordingTrim(
      { level: -14.6, peak: -0.85 },
      { trim: -0.4, level: -15.05, peak: -1.37 },
    ),
  ).toBeCloseTo(-0.275, 1);
  expect(nextRecordingTrim({ level: -14.99, peak: -0.88 })).toBeUndefined();
  expect(nextRecordingTrim({ level: -14.6, peak: -1.4 })).toBeUndefined();
});
test("el ajuste de ganancia usa el margen real de AAC y conserva la dinámica", () => {
  // A dynamic 180 s mix with a sharp field recording and soft score. Changing
  // the target a second time drove its true peak back up to -0.17 dBTP.
  expect(mixTrim(-14.7, 0.15)).toBeUndefined();
  expect(mixTrim(-15.09, -3.37)).toBe(1.09);
  expect(mixTrim(-13.2, -0.84)).toBe(-0.81);
  expect(mixTrim(-19, -11)).toBeUndefined();
  expect(mixTrim(-15.2, -1.05)).toBeUndefined();
  expect(mixTrim(-Infinity, -4)).toBeUndefined();
});
test("el control de AAC mide picos tras comprimir sin relajar el umbral", () => {
  expect(mixPasses(-14.47, -0.88)).toBe(false);
  expect(mixPasses(-15, -1)).toBe(true);
  expect(mixPasses(-12.99, -2)).toBe(false);
  expect(mixPasses(-14, -Infinity)).toBe(false);
});
test("una crónica corta conserva principio y despedida sin precipitar treinta vídeos", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...cat,
    targetFrames: 360,
    clips: Array.from({ length: 31 }, (_, i) => ({
      ...clips[0],
      clipId: String(i),
    })),
  });
  const result = compile(storyDraft(catalog, "classic"), catalog, 1);
  expect(result.acts.flat().map((x) => x.clipId)).toEqual([
    "0",
    "10",
    "20",
    "30",
  ]);
  expect(result.durationFrames).toBe(360);
  const mixed = S.decodeUnknownSync(Catalog)({
    ...catalog,
    clips: catalog.clips.map((c, i) => ({ ...c, photo: i === 2 })),
  });
  const roll = compile(storyDraft(mixed, "classic"), mixed, 1);
  expect(roll.acts.flat().map((x) => x.clipId)).toEqual(["0", "2", "10", "30"]);
});

test("dos fuentes de 1,5 s bastan para tres actos breves", () => {
  for (let targetFrames = 45; targetFrames <= 60; targetFrames++) {
    const catalog = S.decodeUnknownSync(Catalog)({
      ...cat,
      targetFrames,
      clips: clips.map((x) => ({ ...x, frames: 45 })),
    });
    for (const style of ["classic", "intimate", "lively"] as const) {
      const result = compile(storyDraft(catalog, style), catalog, 1);
      expect(result.durationFrames).toBe(targetFrames);
      expect(
        result.acts.flat().every((c) => c.outFrame - c.inFrame >= 15),
      ).toBe(true);
    }
  }
});

import { exchanges, phrase, clippedSpeech } from "../src/phrasing";
import { musicPauses, bedVolume } from "../src/mix";
import { speechRegions } from "../src/server/media/speech";
import { finishFilters } from "../src/server/render/finish";
import type { RenderPlan } from "../src/schemas/contracts";
const conversation = S.decodeUnknownSync(Catalog)({
  ...cat,
  targetFrames: 420,
  clips: [
    { ...clips[0], frames: 170 },
    {
      ...clips[1],
      frames: 243,
      voice: [
        { inFrame: 14, outFrame: 59 },
        { inFrame: 84, outFrame: 116 },
        { inFrame: 157, outFrame: 209 },
      ],
    },
    { ...clips[0], clipId: "C", frames: 170 },
  ],
});
const scene = (clipId: string, inFrame: number, outFrame: number) => [
  { clipId, inFrame, outFrame, keepOriginalAudio: false },
];
test("un intercambio con dos pausas gana espacio, preserva los extremos y no se ajusta al pulso", () => {
  const acts = [scene("A", 0, 160), scene("B", 20, 120), scene("C", 0, 160)];
  const framed = phrase(acts, conversation);
  expect(acts[1][0].inFrame).toBe(20);
  expect(framed[1][0]).toMatchObject({
    inFrame: 6,
    outFrame: 225,
    keepOriginalAudio: true,
    muteMusic: true,
  });
  expect(clippedSpeech(framed, conversation)).toEqual([]);
  const edl = compile(
    S.decodeUnknownSync(Draft)({ acts: framed }),
    conversation,
    1,
    false,
  );
  expect(edl.durationFrames).toBe(420);
  expect(clean(edl)).toEqual(framed);
  const pauses = musicPauses(edl.acts.flat());
  const { start, end } = pauses[0];
  expect(bedVolume(pauses, start - 5)).toBeCloseTo(0.5);
  expect(bedVolume(pauses, end + 9)).toBeCloseTo(0.5);
  expect(bedVolume(pauses, start + 90)).toBe(0);
  const snapped = snapToBeat(
    edl,
    {
      method: "manual",
      beats: [start - 2, end + 3],
      musicHash: "m",
      confidence: null,
      onsets: [],
    },
    conversation,
  );
  expect(snapped.edl.acts).toEqual(edl.acts);
  expect(
    suggestScene(edl, conversation, "1-0", "devuelve la música").acts[1][0]
      .muteMusic,
  ).toBe(false);
  const request = review(
    { protectVoices: true, catalog: conversation } as Project,
    acts,
  );
  expect(request[0].acts).toEqual(framed);
});
test("si el intercambio no cabe se avisa sin reproducir medias palabras", () => {
  const acts = [scene("A", 0, 48), scene("B", 14, 89), scene("C", 0, 57)];
  const framed = phrase(acts, conversation);
  expect(framed).toEqual(acts);
  expect(clippedSpeech(framed, conversation)).toEqual([
    { at: 1, last: 1, seconds: 6.5 },
  ]);
  expect(
    review(
      { protectVoices: true, catalog: conversation } as Project,
      framed,
    ).some((x) => x.acts[1][0].keepOriginalAudio),
  ).toBe(false);
});
test("un único plano hablado atraviesa los actos sin microcortes, fundidos ni música intermedia", () => {
  const framed = phrase(
    [scene("B", 0, 64), scene("B", 64, 160), scene("B", 160, 243)],
    conversation,
  );
  expect(musicPauses(framed.flat())).toEqual([{ start: 0, end: 243 }]);
  expect(clippedSpeech(framed, conversation)).toEqual([]);
  const edl = compile(
    S.decodeUnknownSync(Draft)({ acts: framed }),
    conversation,
    1,
  );
  const plan = { edl } as RenderPlan;
  expect(
    finishFilters(
      {
        color: "natural",
        title: "",
        credit: "",
        dissolve: false,
        crossfade: true,
      },
      plan,
      ".",
    ),
  ).toBe("");
});
test("un saludo breve solo baja la música y un cierre quieto respira", () => {
  const catalog = S.decodeUnknownSync(Catalog)({
    ...conversation,
    clips: [
      conversation.clips[0],
      { ...conversation.clips[1], voice: [{ inFrame: 15, outFrame: 29 }] },
      { ...conversation.clips[2], photo: true },
    ],
  });
  const framed = phrase(
    [scene("A", 0, 150), scene("B", 0, 60), scene("C", 10, 52)],
    catalog,
  );
  expect(framed[1][0].keepOriginalAudio).toBe(true);
  expect(musicPauses(framed.flat())).toEqual([]);
  expect(framed[2][0].outFrame - framed[2][0].inFrame).toBe(84);
  expect(
    exchanges({
      ...catalog.clips[1],
      transcript: [{ inFrame: 78, outFrame: 96, text: "Hola" }],
    }),
  ).toHaveLength(2);
});
test("la detección rechaza picos, respeta pausas cortas, vacía al final y limita el último tramo", () => {
  expect(speechRegions([0, 1, 0, 0, 0, 0], 6)).toEqual([]);
  expect(speechRegions([1, 1, 1, 0, 0, 1, 1, 1, 1], 9)).toEqual([
    { inFrame: 0, outFrame: 9 },
  ]);
  expect(() =>
    compile(
      S.decodeUnknownSync(Draft)({
        acts: clean(e).map((a) =>
          a.map((c) => ({ ...c, muteMusic: true, keepOriginalAudio: false })),
        ),
      }),
      cat,
      1,
    ),
  ).toThrow();
});
test("solo una propuesta explícita puede extender el borrador y queda limitada por la música", () => {
  const acts = [scene("A", 0, 48), scene("B", 14, 89), scene("C", 0, 57)];
  const project = {
    protectVoices: true,
    catalog: conversation,
    musicId: "walzer-tender",
    edl: compile(S.decodeUnknownSync(Draft)({ acts }), conversation, 1),
    revision: 1,
  } as Project;
  const option = review(project, acts)[0];
  expect(option.title).toBe("Dar tiempo a la conversación");
  expect(option.acts[1][0]).toMatchObject({
    inFrame: 6,
    outFrame: 225,
    muteMusic: true,
    keepOriginalAudio: true,
  });
  expect(option.acts[0]).toEqual(acts[0]);
  expect(option.acts[2]).toEqual(acts[2]);
  const raw = JSON.stringify({
    revision: 1,
    catalogHash: project.edl!.catalogHash,
    durationFrames: 324,
    acts: option.acts,
    finish: { color: "natural", dissolve: false, title: "", credit: "" },
  });
  expect(recover(project, raw)?.acts).toEqual(option.acts);
  const limited = { ...project, musicId: "original", musicFrames: 220 };
  expect(recover(limited, raw)).toBeUndefined();
  expect(review(limited, acts).some((s) => s.title === option.title)).toBe(
    false,
  );
});

import {
  interpretSpanish,
  highlights,
  suggestedScore,
  audibleHighlights,
} from "../src/dialogue";
import { alignWords, transcribe } from "../src/server/media/transcribe";
test.each([
  ["Mamá, ¿te acuerdas de ese árbol? Lo plantamos cuando naciste.", "memory"],
  ["No lo logramos. Casi ganamos.", "unknown"],
  ["¡Lo logramos! Llenamos las tres canastas.", "celebration"],
  ["¡Feliz cumpleaños!", "celebration"],
  ["Gracias por estar aquí.", "tender"],
  ["Te quiero, mamá.", "tender"],
  ["No te quiero.", "unknown"],
  ["¿Dónde dejamos las cajas? Al lado de la puerta.", "routine"],
  ["¿Te acuerdas de las llaves?", "unknown"],
  ["Estoy muy orgullosa de ustedes.", "tender"],
  ["Lo logramos, pero no me grabes.", "delicate"],
  ["El sábado iremos al parque.", "unknown"],
])("interpreta el contexto de «%s»", (text, tone) =>
  expect(interpretSpanish(text)).toBe(tone),
);

const dialogueCatalog = (text: string) =>
  S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      { ...clips[0], frames: 150 },
      {
        ...clips[1],
        frames: 150,
        transcript: [{ text, inFrame: 10, outFrame: 65, intent: "unknown" }],
      },
      { ...clips[0], frames: 150, clipId: "C" },
    ],
  });
test("el mismo intervalo hablado cambia el acompañamiento según las palabras, solo si se escucha entero", () => {
  const initial = [scene("A", 0, 90), scene("B", 8, 72), scene("C", 0, 86)];
  const memory = dialogueCatalog("Cuando eras chica íbamos juntas.");
  const joy = dialogueCatalog("¡Lo conseguimos!");
  const sensitive = dialogueCatalog("No me grabes. Es mi cumpleaños.");
  const quiet = phrase(initial, memory),
    festive = phrase(initial, joy),
    privateEdit = phrase(initial, sensitive);
  expect(quiet[1][0]).toMatchObject({
    keepOriginalAudio: true,
    muteMusic: true,
    outFrame: 95,
  });
  expect(festive[1][0].keepOriginalAudio).toBe(true);
  expect(festive[1][0].muteMusic).toBeFalsy();
  expect(suggestedScore(quiet, memory)).toBe("walzer-memory");
  expect(suggestedScore(festive, joy)).toBe("walzer-play");
  expect(privateEdit[1][0].keepOriginalAudio).toBe(false);
  expect(suggestedScore(privateEdit, sensitive)).toBeUndefined();
  expect(suggestedScore(initial, memory)).toBeUndefined();
  expect(
    audibleHighlights(
      [
        scene("A", 0, 90),
        [{ ...quiet[1][0], outFrame: 55 }],
        scene("C", 0, 90),
      ],
      memory,
    ),
  ).toEqual([]);
});
test("la logística deja tiempo al recuerdo cuando no caben ambos", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...conversation,
    clips: [
      conversation.clips[0],
      {
        ...clips[1],
        clipId: "D",
        transcript: [
          {
            inFrame: 2,
            outFrame: 115,
            intent: "unknown",
            text: "¿Dónde dejamos las cajas?",
          },
        ],
      },
      {
        ...conversation.clips[1],
        transcript: [
          {
            inFrame: 84,
            outFrame: 116,
            intent: "unknown",
            text: "Lo plantamos cuando naciste.",
          },
        ],
      },
      conversation.clips[2],
    ],
  });
  const acts = [
    scene("A", 0, 90),
    [...scene("D", 0, 120), ...scene("B", 30, 130)],
    scene("C", 0, 110),
  ];
  const next = phrase(acts, album);
  const result = compile(S.decodeUnknownSync(Draft)({ acts: next }), album, 1);
  expect(result.durationFrames).toBe(420);
  expect(next[1][0].keepOriginalAudio).toBe(false);
  expect(next[1][1]).toMatchObject({
    keepOriginalAudio: true,
    muteMusic: true,
  });
  expect(suggestedScore(next, album)).toBe("walzer-memory");
});
test("una grabación larga encuadra el relato tardío a través de tres actos", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      {
        ...clips[1],
        frames: 700,
        transcript: [
          {
            inFrame: 0,
            outFrame: 120,
            text: "¿Dónde dejamos las cajas?",
            intent: "unknown",
          },
          {
            inFrame: 532,
            outFrame: 605,
            text: "Gracias por acompañarme.",
            intent: "unknown",
          },
        ],
      },
    ],
  });
  const acts = storyDraft(album, "classic", true).acts;
  const next = phrase(acts, album);
  expect(highlights(album.clips[0])[0].tone).toBe("tender");
  expect(next[0][0].inFrame).toBe(520);
  expect(next.flat().every((c) => c.keepOriginalAudio && c.muteMusic)).toBe(
    true,
  );
  expect(suggestedScore(next, album)).toBe("walzer-tender");
  expect(
    suggestedScore(
      [next[0], [{ ...next[1][0], keepOriginalAudio: false }], next[2]],
      album,
    ),
  ).toBeUndefined();
});
test("descarta texto sin voz, recorta el exceso de Whisper y conserva los límites de Silero", () => {
  const clip = { ...cat.clips[1], voice: [{ inFrame: 48, outFrame: 101 }] };
  expect(
    alignWords(
      {
        transcription: [
          { offsets: { from: 0, to: 1000 }, text: "Texto fantasma." },
          { offsets: { from: 1200, to: 5500 }, text: "  Lo logramos. " },
        ],
      },
      clip,
    ),
  ).toEqual([
    {
      inFrame: 48,
      outFrame: 101,
      text: "Lo logramos.",
      intent: "unknown",
      omissionBefore: true,
    },
  ]);
  expect(alignWords({ transcription: [] }, clip)).toEqual([]);
  expect(() => alignWords({ transcription: [null] }, clip)).toThrow();
});

test.each([400, 205])(
  "elige la celebración si no caben los %i fotogramas del recuerdo",
  (frames) => {
    const album = S.decodeUnknownSync(Catalog)({
      ...cat,
      targetFrames: 270,
      clips: [
        { ...clips[0], frames: 150 },
        {
          ...clips[1],
          frames: 670,
          transcript: [
            {
              inFrame: 18,
              outFrame: 78,
              text: "¡Lo logramos!",
              intent: "unknown",
            },
            {
              inFrame: 200,
              outFrame: 200 + frames,
              text: "Cuando naciste",
              intent: "unknown",
            },
          ],
        },
        { ...clips[0], clipId: "C", frames: 150 },
      ],
    });
    const draft = storyDraft(album, "classic", true);
    const next = phrase(draft.acts, album);
    const validated = compile(
      S.decodeUnknownSync(Draft)({ acts: next }),
      album,
      1,
    );
    expect(validated.durationFrames).toBe(270);
    expect(next[1][0].inFrame).toBeLessThanOrEqual(18);
    expect(next[1][0].outFrame).toBeGreaterThanOrEqual(78);
    expect(next[1][0].outFrame).toBeLessThanOrEqual(200);
    expect(next[1][0].keepOriginalAudio).toBe(true);
    expect(suggestedScore(next, album)).toBe("walzer-play");
  },
);

import { fit as fitDraft } from "../src/server/editorial/direct";
test("completa una selección al final de los clips con el margen anterior disponible y sin solapes", () => {
  const selected = structuredClone(draft);
  Object.assign(selected.acts[0][0], { inFrame: 90, outFrame: 120 });
  Object.assign(selected.acts[1][0], { inFrame: 90, outFrame: 120 });
  Object.assign(selected.acts[2][0], { inFrame: 60, outFrame: 90 });
  const fitted = fitDraft(selected, cat, 1);
  expect(fitted.durationFrames).toBe(180);
  expect(fitted.acts.flat().map((c) => [c.inFrame, c.outFrame])).toEqual([
    [90, 120],
    [45, 120],
    [15, 90],
  ]);
  expect(selected.acts[1][0].inFrame).toBe(90);
  expect(() => fitDraft(selected, { ...cat, targetFrames: 241 }, 1)).toThrow();
  Object.assign(selected.acts[0][0], { inFrame: 85 });
  expect(() => fitDraft(selected, cat, 1)).toThrow();
});

test.each([179, 180, 181])(
  "Crónica conserva el orden y deja el micrófono apagado a %i f",
  (targetFrames) => {
    const album = { ...cat, targetFrames };
    const result = compile(storyDraft(album, "classic", false), album, 1);
    const cuts = result.acts.flat();
    expect(cuts.map((cut) => cut.clipId)).toEqual(["A", "A", "B"]);
    expect(cuts[0].outFrame).toBe(cuts[1].inFrame);
    expect(cuts.every((cut) => !cut.keepOriginalAudio)).toBe(true);
    expect(result.durationFrames).toBe(targetFrames);
  },
);

test("otra toma cambia la fotografía aunque el mismo archivo tenga otros fotogramas disponibles", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: ["A", "B", "C", "D"].map((clipId) => ({
      ...clips[0],
      clipId,
      photo: true,
    })),
  });
  const edl = compile(storyDraft(album, "classic"), album, 1);
  const next = suggestScene(edl, album, "0-0", "Otra toma");
  expect(next.acts[0][0].clipId).toBe("B");
  expect(next.acts.slice(1)).toEqual(edl.acts.slice(1));
});

test("una instrucción visual no abre el micrófono, y tampoco ofrece activar una conversación delicada", () => {
  const album = dialogueCatalog("No lo compartas.");
  const acts = [scene("A", 0, 75), scene("C", 0, 60), scene("A", 75, 120)];
  const edl = compile({ acts }, album, 1);
  const next = suggestScene(edl, album, "0-0", "Otra toma");
  expect(next.acts[0][0]).toMatchObject({
    clipId: "B",
    keepOriginalAudio: false,
  });
  expect(() => suggestScene(next, album, "0-0", "Mantén el audio")).toThrow(
    "Revisa la conversación",
  );
  expect(() =>
    suggestScene(edl, album, "0-0", "Busca una conversación"),
  ).toThrow("No hay");
  const safe = dialogueCatalog("Te quiero mucho.");
  const shorter = compile({ acts }, safe, 1);
  expect(() =>
    suggestScene(shorter, safe, "2-0", "Busca una conversación"),
  ).toThrow("No hay");
});

test("un reemplazo conserva la pausa de música y no hereda el audio de una grabación delicada", () => {
  const sensitive = dialogueCatalog("No me grabes.");
  const album = S.decodeUnknownSync(Catalog)({
    ...sensitive,
    clips: [...sensitive.clips, { ...clips[1], clipId: "D" }],
  });
  const edl = compile(
    {
      acts: [
        scene("A", 0, 45),
        [{ ...scene("D", 0, 90)[0], keepOriginalAudio: true, muteMusic: true }],
        scene("C", 0, 45),
      ],
    },
    album,
    1,
  );
  const change = {
    action: "edit",
    projectId: "x",
    commandId: "edit",
    expectedRevision: 1,
    cutId: "1-0",
  } as const;
  for (const patch of [
    { op: "replace", clipId: "B", start: 0 },
    { op: "audio", keep: false },
  ] as const) {
    expect(
      edit(edl, album, { ...change, change: patch }).acts[1][0],
    ).toMatchObject({ muteMusic: true, keepOriginalAudio: false });
  }
  expect(suggestScene(edl, album, "1-0", "Sin audio").acts[1][0]).toMatchObject(
    { muteMusic: true, keepOriginalAudio: false },
  );
});

test("la revisión conserva el silencio al sustituir un plano repetido", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: ["A", "B", "C", "D"].map((clipId, i) => ({
      ...clips[0],
      clipId,
      signature: i < 2 ? "x" : clipId,
    })),
  });
  const acts = [
    scene("A", 0, 60),
    [{ ...scene("B", 0, 60)[0], muteMusic: true }],
    scene("C", 0, 60),
  ];
  const [tip] = review({ catalog: album } as Project, acts);
  expect(tip.acts[1][0]).toMatchObject({
    clipId: "D",
    keepOriginalAudio: false,
    muteMusic: true,
  });
});

test("el ajuste al pulso no elimina el fotograma de un gesto", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      { ...clips[0], moments: [{ kind: "abrazo", inFrame: 59, outFrame: 60 }] },
      clips[1],
    ],
  });
  const timeline = structuredClone(draft);
  Object.assign(timeline.acts[1][0], { inFrame: 10, outFrame: 70 });
  const edl = compile(timeline, album, 1, false);
  const result = snapToBeat(
    edl,
    {
      musicHash: "x",
      method: "manual",
      beats: [58],
      onsets: [],
      confidence: null,
    },
    album,
  );
  expect(result.changes[0]).toMatchObject({
    actual: 60,
    reason: "Gesto protegido",
  });
  expect(result.edl.acts).toEqual(edl.acts);
});

test("los gestos pedidos se conservan al dar espacio a la conversación y las coincidencias se comprueban al final", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: ["A", "B", "C"].map((clipId) => ({
      ...clips[0],
      clipId,
      frames: 300,
      ...(clipId === "C"
        ? {
            hasAudio: true,
            moments: [{ kind: "abrazo", inFrame: 45, outFrame: 46 }],
            voice: [{ inFrame: 60, outFrame: 120 }],
          }
        : {}),
    })),
  });
  const project = {
    catalog: album,
    edl: compile(assemble(album), album, 1),
    protectVoices: true,
  } as Project;
  const options = ideas(project, "Termina con un abrazo");
  expect(options).toHaveLength(3);
  for (const option of options) {
    const last = option.acts[2][0];
    expect(option.missing).toEqual([]);
    expect(last.clipId).toBe("C");
    expect(last.inFrame).toBeLessThanOrEqual(45);
    expect(last.outFrame).toBeGreaterThanOrEqual(120);
    expect(last.keepOriginalAudio).toBe(true);
    expect(compile(option, album, 1).durationFrames).toBe(180);
  }
});

test("el director solo da por oída la voz si se oye completa tras ajustar el montaje", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      {
        ...clips[1],
        clipId: "A",
        frames: 300,
        transcript: [
          {
            inFrame: 10,
            outFrame: 100,
            intent: "tender",
            text: "Te quiero mucho",
          },
        ],
      },
      { ...clips[0], clipId: "B", frames: 300 },
      { ...clips[0], clipId: "C", frames: 300 },
    ],
  });
  const project = {
    catalog: album,
    edl: compile(assemble(album), album, 1),
    protectVoices: true,
  } as Project;
  for (const option of ideas(project, "Empieza con la voz")) {
    expect(option.acts[0][0]).toMatchObject({
      inFrame: 10,
      outFrame: 100,
      keepOriginalAudio: true,
    });
    expect(option.missing).toEqual([]);
  }
  for (const option of ideas(project, "Empieza con la voz, solo música")) {
    expect(option.missing).toContain("voz");
  }
});

test("una grabación continua sin sonido no introduce transiciones, y silenciar parte de la frase se detecta", () => {
  const acts = [scene("B", 0, 60), scene("B", 60, 150), scene("B", 150, 243)];
  const edl = compile({ acts }, conversation, 1);
  const look = {
    color: "natural",
    title: "",
    credit: "",
    dissolve: true,
  } as const;
  const plan = { edl } as RenderPlan;
  expect(finishFilters({ ...look, crossfade: true }, plan, ".")).toBe("");
  expect(finishFilters(look, plan, ".").match(/fade=in/g)).toHaveLength(1);
  expect(clippedSpeech(acts, conversation)).toEqual([]);
  acts[0][0].keepOriginalAudio = acts[2][0].keepOriginalAudio = true;
  expect(clippedSpeech(acts, conversation)).toEqual([
    { at: 0, last: 2, seconds: 6.5, muted: [1] },
  ]);
  const [repair] = review(
    { catalog: conversation, protectVoices: true } as Project,
    acts,
  );
  expect(repair.at).toBe(1);
  expect(repair.acts).toEqual([
    acts[0],
    [{ ...acts[1][0], keepOriginalAudio: true }],
    acts[2],
  ]);
  expect(clippedSpeech(repair.acts, conversation)).toEqual([]);
});

test("sin voz silencia solo el micrófono y solo música reactiva la pista", () => {
  const album = dialogueCatalog("Te quiero mucho.");
  const acts = [
    scene("A", 0, 45),
    [{ ...scene("B", 0, 90)[0], keepOriginalAudio: true, muteMusic: true }],
    scene("C", 0, 45),
  ];
  const edl = compile({ acts }, album, 1);
  const project = { catalog: album, edl, protectVoices: true } as Project;
  const silent = ideas(project, "sin voz y sin música");
  expect(silent.length).toBeGreaterThan(0);
  for (const variant of silent)
    expect(
      variant.acts.flat().every((c) => c.muteMusic && !c.keepOriginalAudio),
    ).toBe(true);
  for (const instruction of ["sin voz", "silencia las voces", "solo música"]) {
    const changed = suggestScene(edl, album, "1-0", instruction);
    expect(changed.acts[1][0]).toMatchObject({
      ...edl.acts[1][0],
      keepOriginalAudio: false,
      muteMusic: instruction !== "solo música",
    });
    const variants = ideas(
      { catalog: album, edl, protectVoices: true } as Project,
      instruction,
    );
    expect(variants.length).toBeGreaterThan(0);
    for (const option of variants) {
      expect(option.acts.flat().every((x) => !x.keepOriginalAudio)).toBe(true);
      for (const c of option.acts
        .flat()
        .filter((c) => c.clipId === "B" && c.inFrame < 90))
        expect(c.muteMusic).toBe(instruction !== "solo música");
      expect(option.missing).toEqual([]);
    }
  }
});

test("la petición de un gesto y un cambio de música se cumplen en la misma toma", () => {
  const album = S.decodeUnknownSync(Catalog)({
    ...cat,
    clips: [
      ...clips,
      {
        ...clips[1],
        clipId: "D",
        moments: [{ kind: "abrazo", inFrame: 54, outFrame: 55 }],
      },
    ],
  });
  const edl = compile(draft, album, 1);
  const changed = suggestScene(
    edl,
    album,
    "0-0",
    "Otra toma con un abrazo sin música",
  );
  expect(changed.acts[0][0]).toMatchObject({
    clipId: "D",
    keepOriginalAudio: false,
    muteMusic: true,
  });
  expect(changed.acts[0][0].inFrame).toBeLessThanOrEqual(54);
  expect(changed.acts[0][0].outFrame).toBeGreaterThanOrEqual(55);
});

test("el fundido del ambiente deja intactas la conversación y una risa en el borde", () => {
  const scene = e.acts[1][0];
  const field = { ...cat.clips[1], voice: [], laughter: [], transcript: [] };
  expect(ambientEdge(scene, field)).toBe(true);
  expect(ambienceReduction(-46)).toBe(0);
  expect(ambienceReduction(-26)).toBe(4);
  expect(ambienceReduction(-18)).toBe(10);
  expect(ambienceReduction(Number.NaN)).toBe(0);
  expect(ambientEdge(scene, cat.clips[1])).toBe(false);
  expect(ambientEdge({ ...scene, muteMusic: true }, field)).toBe(false);
  expect(
    ambientEdge(scene, { ...field, voice: [{ inFrame: 2, outFrame: 32 }] }),
  ).toBe(false);
  expect(
    ambientEdge(scene, { ...field, laughter: [{ inFrame: 57, outFrame: 60 }] }),
  ).toBe(false);
  expect(
    ambientEdge(scene, { ...field, laughter: [{ inFrame: 60, outFrame: 70 }] }),
  ).toBe(true);
  expect(edgeFades([scene], 0, true)).toContain("ns=9600");
  expect(edgeFades([scene], 0, false)).toContain("ns=576");
});

test("la exportación muestra solo fotogramas completos, incluso con datos parciales", async () => {
  const { frameProgress } = await import("../src/server/media/process");
  const steps: number[] = [];
  const read = frameProgress(300, (n) => steps.push(n));
  read("fra");
  read("me=   12\nfps=30\nstream_0_0_q=22.0\nframe=7\nframe=12\nfr");
  read("ame=33\r\nframe=1e6\nframe=300\nprogress=end\n");
  expect(steps).toEqual([12, 33, 300]);
});

test("la escucha usa los contadores finales aunque FFmpeg informe cero al empezar", async () => {
  const { completePassage } = await import("../src/server/media/passage");
  const audio = "samples=50176+1024\n";
  const final = "frame=32\nfps=0.00\nprogress=end\n";
  // FFmpeg 6 on Ubuntu prints an immediate zero, even with a long -stats_period.
  const start = "frame=0\nprogress=continue\n";
  expect(completePassage(start + audio + final, 32, true)).toBe(true);
  expect(completePassage(audio + final, 32, true)).toBe(true);
  expect(completePassage(start + audio + "progress=end\n", 32, false)).toBe(
    true,
  );
  expect(completePassage(start + audio + "progress=end\n", 32, true)).toBe(
    false,
  );
  expect(
    completePassage(start + audio + "frame=32\nprogress=continue\n", 32, true),
  ).toBe(false);
  expect(
    completePassage(
      "frame=32\nprogress=continue\n" + audio + "frame=31\nprogress=end\n",
      32,
      true,
    ),
  ).toBe(false);
  expect(completePassage(audio + "samples=51200+1\n" + final, 32, true)).toBe(
    false,
  );
  expect(completePassage("samples=50176+1023\n" + final, 32, true)).toBe(false);
  expect(completePassage(final, 32, true)).toBe(false);
});

test("la energía del corte limita la corrección de los sonidos fuertes", () => {
  expect(ambienceReduction(-31, -27.6)).toBeCloseTo(4.4);
  expect(ambienceReduction(-31.3, -27.4)).toBeCloseTo(4.6);
  expect(ambienceReduction(-55.6, -53.1)).toBe(0);
  expect(ambienceReduction(-41, -21)).toBe(0);
  expect(ambienceReduction(-35, -21)).toBe(1);
  expect(ambienceReduction(-18, -12)).toBe(10);
  expect(ambienceReduction(-26, NaN)).toBe(4);
  expect(ambienceReduction(NaN, -18)).toBe(0);
});

test("la pista solo acompaña los bordes exteriores del ambiente fuerte", () => {
  const shot = e.acts[1][0];
  const plan: Edl = { ...e, acts: [[shot], [shot], [shot]] };
  const all = [true, true, true];
  expect(ducking(plan, all, [false, true, false])).toEqual([
    { start: 0, end: 180 },
  ]);
  expect(ducking(plan, all, [true, false, false])).toEqual([
    { start: 0, end: 180, down: 0.45 },
  ]);
  expect(ducking(plan, all, [false, false, true])).toEqual([
    { start: 0, end: 180, up: 0.4 },
  ]);
  expect(ducking(plan, [false, true, false], all)).toEqual([
    { start: 60, end: 120, down: 0.45, up: 0.4 },
  ]);
});

test("el cierre discreto no vuelve a subir sobre la última foto, mantiene el silencio y se adapta a películas cortas", async () => {
  const { endingGain } = await import("../src/mix");
  const low = 10 ** (-18 / 20);
  for (const duration of [45, 150, 300, 5400, 18000]) {
    const values = Array.from({ length: duration }, (_, frame) =>
      endingGain(duration, frame),
    );
    expect(values[0]).toBe(1);
    expect(values.at(-1)).toBeCloseTo(low);
    expect(
      values.every(
        (x, i) =>
          Number.isFinite(x) &&
          x >= low - 1e-8 &&
          x <= 1 &&
          (!i || x <= values[i - 1] + 1e-8),
      ),
    ).toBe(true);
  }
  expect(endingGain(5400, 5000)).toBe(1);
  expect(endingGain(5400, 5282)).toBeCloseTo(low);
});

test("el cierre tranquilo llega antes de una grabación final sin música y no levanta los silencios", async () => {
  const { endingRamp, endingGain } = await import("../src/mix");
  const end = 5193;
  const pauses = [
    { start: 120, end: 362 },
    { start: end, end: 5400 },
  ];
  expect(endingRamp(5400, pauses)).toEqual(endingRamp(end));
  expect(endingRamp(5400, pauses.slice(0, 1))).toEqual(endingRamp(5400));
  expect(endingGain(5400, 5123, pauses)).toBeCloseTo(10 ** (-18 / 20));
  expect(endingGain(5400, 5200, pauses) * bedVolume(pauses, 5200)).toBe(0);
  expect(Number.isFinite(endingGain(90, 20, [{ start: 0, end: 90 }]))).toBe(
    true,
  );
  const cuts = [15, 30, 45].map((n, i) => ({
    inFrame: 0,
    outFrame: n,
    muteMusic: i > 0,
    clipId: String(i),
    keepOriginalAudio: i > 0,
  }));
  expect(endingRamp(90, musicPauses(cuts))).toEqual(endingRamp(90));
  const outro = musicPauses([{ ...cuts[0], outFrame: 120 }, cuts[1], cuts[2]]);
  expect(endingRamp(195, outro)).toEqual(endingRamp(120));
});

test("una foto insertada no cambia el objetivo del director en tomas posteriores", async () => {
  const { indexTimeline, changedRanges, comparisonSide } =
    await import("../src/comparison");
  const take = (clipId: string, duration: number) => ({
    clipId,
    inFrame: 0,
    outFrame: duration,
    keepOriginalAudio: false,
  });
  const common = [take("intro", 120)];
  const last = take("laguna", 149);
  const a = indexTimeline([
    ...common,
    ...Array.from({ length: 11 }, (_, i) =>
      take("antes" + i, i === 0 ? 276 : 120),
    ),
    last,
  ]);
  const b = indexTimeline([
    ...common,
    ...Array.from({ length: 13 }, (_, i) =>
      take("más" + i, i === 0 ? 36 : 120),
    ),
    last,
  ]);
  expect(a.locate(1650)).toEqual({ index: 12, offset: 54, frame: 1650 });
  expect(b.locate(1650)).toEqual({ index: 14, offset: 54, frame: 1650 });
  expect(changedRanges(a, b)).toEqual([120]);
  expect(changedRanges(a, a)).toEqual([]);
  expect(a.locate(1745).frame).toBe(1744);
  expect(comparisonSide(a, b, 1650)).toBe("saved");
  expect(comparisonSide(a, b, 120)).toBe("different");
  expect(comparisonSide(a, indexTimeline(common), 120)).toBe("missing");
  const retimed = indexTimeline([{ ...common[0], inFrame: 4, outFrame: 124 }]);
  expect(comparisonSide(a, retimed, 10)).toBe("different");
  const overlay = indexTimeline(
    [{ ...common[0], cutawayPhotoId: "foto" }],
    new Map([["foto", 40]]),
  );
  expect(comparisonSide(a, overlay, 39)).toBe("saved");
  expect(comparisonSide(a, overlay, 40)).toBe("different");
  expect(comparisonSide(a, overlay, 80)).toBe("saved");
  expect(
    changedRanges(a, indexTimeline(a.shots.slice(0, -1).map((x) => x.cut))),
  ).toEqual([1596]);
});

test("distingue el transcriptor ausente, un resultado vacío y un fallo de ejecución", async () => {
  const tmp = mkdtempSync(join(tmpdir(), "heirloom-transcription-"));
  const wav = join(tmp, "source.wav");
  const binary = join(tmp, "whisper-test");
  const model = join(tmp, "model");
  const run = () =>
    transcribe(wav, clips[1], tmp, new AbortController().signal);
  try {
    vi.stubEnv("WHISPER_PATH", binary);
    vi.stubEnv("WHISPER_MODEL", model);
    expect(await run()).toEqual({ issue: "unavailable" });
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "anullsrc=d=0.5",
      wav,
    ]);
    writeFileSync(model, "");
    writeFileSync(
      binary,
      `#!${process.execPath}
const fs = require("node:fs");
fs.writeFileSync(process.argv[process.argv.indexOf("-of") + 1] + ".json", '{"transcription":[]}');
`,
      { mode: 0o700 },
    );
    expect(await run()).toEqual({ lines: [] });
    writeFileSync(
      binary,
      `#!${process.execPath}
const fs = require("node:fs");
if (!process.argv.includes("-ojf")) process.exit(1);
fs.writeFileSync(process.argv[process.argv.indexOf("-of") + 1] + ".json", JSON.stringify({transcription:[
  {text:"No se pudo comprobar.",offsets:{from:0,to:1600}},
  {text:"Vamos",offsets:{from:1600,to:2300},tokens:[{text:"Vamos",p:.94}]}
]}));
`,
    );
    const mixed = await transcribe(
      wav,
      { ...clips[1], voice: [{ inFrame: 0, outFrame: 120 }] },
      tmp,
      new AbortController().signal,
    );
    expect(mixed).toEqual({
      lines: [
        {
          inFrame: 48,
          outFrame: 69,
          text: "Vamos",
          intent: "unknown",
          omissionBefore: true,
        },
      ],
    });
    writeFileSync(binary, "#!/bin/sh\nexit 1\n");
    expect(await run()).toEqual({ issue: "failed" });
  } finally {
    vi.unstubAllEnvs();
    rmSync(tmp, { recursive: true, force: true });
  }
});

test("quiet return follows only the latest completed music pause in movie time", async () => {
  const { quietReturnGain } = await import("../src/mix");
  const pauses = [
    { start: 35, end: 67 },
    { start: 172, end: 205 },
  ];
  const gain = (frame: number) => quietReturnGain(pauses, frame);
  expect(quietReturnGain([], 500)).toBe(1);
  expect(gain(66)).toBe(1);
  expect(gain(67)).toBe(0.4);
  expect(gain(112)).toBe(0.4);
  expect(gain(157)).toBeCloseTo(0.4 + 0.3 * (1 - Math.SQRT1_2), 10);
  expect(gain(202)).toBeCloseTo(0.7, 10);
  expect(gain(205)).toBe(0.4);
  expect(gain(250)).toBe(0.4);
  expect(gain(340)).toBeCloseTo(0.7, 10);
  expect(gain(430)).toBe(1);
  expect(gain(500)).toBe(1);
});

import { canUseOriginalAudio } from "../src/dialogue";
import {
  extendVoiceTiming,
  needsAnotherListen,
} from "../src/server/media/speech";
import { alignTranscript } from "../src/server/media/transcribe";

const voiceSpan = (inFrame: number, outFrame: number) => ({
  inFrame,
  outFrame,
});
test("una pregunta y su eco se conservan en una grabación exterior sin promover un chirrido aislado", () => {
  const first = [voiceSpan(27, 51), voiceSpan(528, 571)];
  const second = [
    voiceSpan(26, 50),
    voiceSpan(278, 354),
    voiceSpan(357, 456),
    voiceSpan(473, 722),
  ];
  expect(needsAnotherListen(first, 722)).toBe(true);
  const voice = extendVoiceTiming(first, second);
  expect(exchanges({ ...clips[1], frames: 722, voice })).toEqual([
    voiceSpan(27, 51),
    voiceSpan(278, 722),
  ]);
  expect(first).toEqual([voiceSpan(27, 51), voiceSpan(528, 571)]);
  expect(extendVoiceTiming([], [voiceSpan(30, 52)])).toEqual([]);
  expect(
    extendVoiceTiming([], [voiceSpan(361, 395), voiceSpan(406, 435)]),
  ).toEqual([voiceSpan(361, 395), voiceSpan(406, 435)]);
  expect(
    extendVoiceTiming([], [voiceSpan(30, 48), voiceSpan(97, 120)]),
  ).toEqual([]);
  expect(
    extendVoiceTiming(
      [voiceSpan(134, 159), voiceSpan(631, 662)],
      [voiceSpan(129, 157), voiceSpan(631, 660)],
    ),
  ).toEqual([voiceSpan(134, 159), voiceSpan(631, 662)]);
});
test("la segunda escucha respeta voces continuas, tiempo de proceso e intervalos ya protegidos", () => {
  expect(needsAnotherListen([], 2100)).toBe(true);
  expect(needsAnotherListen([], 36000)).toBe(false);
  expect(needsAnotherListen([voiceSpan(30, 133)], 902)).toBe(false);
  expect(needsAnotherListen([voiceSpan(30, 75), voiceSpan(98, 135)], 190)).toBe(
    false,
  );
  expect(
    extendVoiceTiming(
      [voiceSpan(0, 30), voiceSpan(47, 80)],
      [voiceSpan(2, 70)],
    ),
  ).toEqual([voiceSpan(0, 30), voiceSpan(47, 80)]);
  expect(
    extendVoiceTiming(
      [voiceSpan(0, 30), voiceSpan(47, 80)],
      [voiceSpan(2, 128)],
    ),
  ).toEqual([voiceSpan(0, 128)]);
});
const timedText = (
  from: number,
  to: number,
  text: string,
  confidences?: number[],
) => ({
  offsets: { from, to },
  text,
  ...(confidences
    ? {
        tokens: confidences.map((p, i) => ({
          text: text.split(" ")[i] ?? ".",
          p,
        })),
      }
    : {}),
});
test("una frase de un fotograma o una conjetura de Whisper no se convierte en subtítulo ni en cita", () => {
  const clip = {
    ...clips[1],
    frames: 722,
    voice: [voiceSpan(27, 51), voiceSpan(528, 571)],
  };
  expect(
    alignWords(
      {
        transcription: [
          timedText(0, 1000, "Ah."),
          timedText(1000, 2000, "(laughs)"),
          timedText(
            17000,
            19000,
            "Is that really all?",
            [0.95, 0.91, 0.16, 0.96],
          ),
          timedText(19000, 20000, "Is that happening?"),
        ],
      },
      clip,
    ),
  ).toEqual([
    {
      inFrame: 30,
      outFrame: 51,
      text: "(laughs)",
      intent: "unknown",
      omissionBefore: true,
    },
  ]);
  // The gap between two tiny intersections is not acoustic support.
  expect(
    alignWords(
      { transcription: [timedText(1600, 17700, "An entire sentence.")] },
      { ...clip, voice: [voiceSpan(27, 50), voiceSpan(529, 571)] },
    ),
  ).toEqual([]);
  expect(
    alignWords(
      {
        transcription: [
          timedText(1000, 2100, "Was that it?", [0.84, 0.99, 0.97]),
        ],
      },
      clip,
    ),
  ).toHaveLength(1);
});
test("una petición de privacidad entrecortada sigue reservada sin publicar palabras dudosas", () => {
  const clip = {
    ...clips[1],
    frames: 210,
    voice: [voiceSpan(0, 61), voiceSpan(150, 207)],
  };
  const result = alignTranscript(
    {
      transcription: [
        timedText(0, 2000, "No me"),
        timedText(2000, 3000, "grabes"),
        timedText(5000, 7000, "Te acuerdas"),
      ],
    },
    clip,
  );
  expect(result.lines.map((s) => s.text)).toEqual(["Te acuerdas"]);
  expect(result.reservedVoice).toMatchObject([voiceSpan(0, 90)]);
  const scanned = {
    ...clip,
    transcript: result.lines,
    reservedVoice: result.reservedVoice,
  };
  expect(canUseOriginalAudio(scanned, voiceSpan(0, 90))).toBe(false);
  expect(canUseOriginalAudio(scanned, voiceSpan(128, 210))).toBe(true);
});

test.each([
  ["No me", "grabes", 0, 60],
  ["Stop", "recording", 60, 120],
])(
  "la palabra justo al borde completa «%s %s» sin volver la frase buscable",
  (first, second, start, end) => {
    const safeClip = {
      ...clips[1],
      frames: 240,
      voice: [voiceSpan(start, end), voiceSpan(188, 238)],
    };
    const result = alignTranscript(
      {
        transcription: [
          timedText(0, 2000, first),
          timedText(2000, 4000, second),
          timedText(6300, 7400, "Otro recuerdo"),
        ],
      },
      safeClip,
    );
    expect(result.lines.map((x) => x.text)).toEqual(["Otro recuerdo"]);
    expect(result.reservedVoice).toHaveLength(1);
    expect(
      canUseOriginalAudio(
        {
          ...safeClip,
          reservedVoice: result.reservedVoice,
          transcript: result.lines,
        },
        voiceSpan(start, end),
      ),
    ).toBe(false);
  },
);

test("una breve coincidencia no justifica todo el texto de una respuesta larga", () => {
  const clip = { ...clips[1], frames: 200, voice: [voiceSpan(12, 19)] };
  const text = timedText(0, 5100, "An entire sentence.", [0.99, 0.98, 0.95]);
  expect(alignWords({ transcription: [text] }, clip)).toHaveLength(0);
});
test("un descarte no une intercambios distantes ni apaga la voz de otro momento", () => {
  const clip = {
    ...clips[1],
    frames: 360,
    voice: [voiceSpan(0, 48), voiceSpan(135, 250)],
  };
  const result = alignTranscript(
    {
      transcription: [
        timedText(
          0,
          1600,
          "Por favor no me grabes",
          [0.9, 0.8, 0.85, 0.08, 0.8],
        ),
        timedText(1530, 4600, "Dudoso", [0.1]),
        timedText(4600, 7000, "Mi infancia"),
      ],
    },
    clip,
  );
  expect(result.lines.map((l) => l.text)).toEqual(["Mi infancia"]);
  expect(result.reservedVoice).toMatchObject([voiceSpan(0, 48)]);
});

import { reading } from "../src/dialogue";
import { captionProject } from "./caption-project";
import { captionsFor } from "../src/captions";

test("una reserva incluye las palabras fuera de la detección sin silenciar el siguiente intercambio", () => {
  const voice = [voiceSpan(20, 60), voiceSpan(110, 160)];
  const clip = { ...clips[1], voice, frames: 180 };
  const result = alignTranscript(
    {
      transcription: [
        timedText(800, 2100, "No me grabes.", [0.1, 0.1, 0.1]),
        timedText(
          3700,
          5200,
          "Aquí jugábamos de niños.",
          [0.98, 0.98, 0.98, 0.98],
        ),
      ],
    },
    clip,
    true,
  );
  const scanned = {
    ...clip,
    transcript: result.lines,
    reservedVoice: result.reservedVoice,
  };
  expect(result.lines.map((x) => x.text)).toEqual(["Aquí jugábamos de niños."]);
  expect(canUseOriginalAudio(scanned, voiceSpan(60, 76))).toBe(false);
  expect(canUseOriginalAudio(scanned, voice[1])).toBe(true);
  expect(exchanges(scanned)).toEqual([voiceSpan(20, 63), voice[1]]);
});

test("el final de una petición rechazada no queda disponible como ambiente", () => {
  const clip = {
    ...clips[1],
    voice: [voiceSpan(4, 60), voiceSpan(130, 190)],
    frames: 200,
  };
  const result = alignTranscript(
    {
      transcription: [
        timedText(200, 2000, "No me", [0.99, 0.96]),
        timedText(2000, 3366, "grabes, por favor.", [0.04, 0.3, 0.95]),
        timedText(4334, 6300, "Otro recuerdo", [0.95, 0.95]),
      ],
    },
    clip,
    true,
  );
  const scanned = {
    ...clip,
    transcript: result.lines,
    reservedVoice: result.reservedVoice,
  };
  expect(canUseOriginalAudio(scanned, voiceSpan(60, 120))).toBe(false);
  expect(canUseOriginalAudio(scanned, voiceSpan(120, 198))).toBe(true);
  expect(result.lines.map((x) => x.text)).toEqual(["Otro recuerdo"]);
});

test("ni la interpretación ni los subtítulos fabrican una petición con dos mitades", () => {
  const p = captionProject(null, { voice: [voiceSpan(40, 104)] });
  const clip = p.catalog!.clips[0];
  const aligned = alignTranscript(
    {
      transcription: [
        timedText(1350, 1750, "No me", [0.98, 0.98]),
        timedText(
          1750,
          2500,
          "acuerdo si prefieres que",
          [0.06, 0.98, 0.94, 0.9],
        ),
        timedText(2500, 3450, "grabes con el móvil.", [0.98, 0.98, 0.98, 0.98]),
      ],
    },
    clip,
    true,
  );
  Object.assign(clip, {
    transcript: aligned.lines,
    reservedVoice: aligned.reservedVoice,
  });
  expect(reading(clip, voiceSpan(40, 104))).toMatchObject({
    tone: "unknown",
    quote: "No me … grabes con el móvil.",
  });
  expect(canUseOriginalAudio(clip, voiceSpan(35, 110))).toBe(true);
  expect(captionsFor(p).map((c) => c.text)).toEqual([
    "No me",
    "… grabes con el móvil.",
  ]);
});

test("un tercio de segundo de sonido no justifica una cita de once palabras", () => {
  const clip = { ...clips[1], voice: [voiceSpan(58, 71)] };
  expect(
    alignTranscript(
      {
        transcription: [
          timedText(
            1340,
            3333,
            "Esta tarde vimos un pequeño pájaro amarillo volando sobre la terraza.",
            Array(11).fill(0.98),
          ),
        ],
      },
      clip,
      true,
    ).lines,
  ).toEqual([]);
});

test("una negación inicial descartada no convierte la respuesta en una dedicatoria", () => {
  const clip = { ...clips[1], voice: [voiceSpan(0, 90)] };
  const aligned = alignTranscript(
    {
      transcription: [
        timedText(0, 450, "No", [0.1]),
        timedText(450, 2450, "te quiero", [0.94, 0.96]),
      ],
    },
    clip,
    true,
  );
  expect(aligned.lines.map((x) => x.text)).toEqual(["te quiero"]);
  expect(
    reading({ ...clip, transcript: aligned.lines }, voiceSpan(0, 90))?.quote,
  ).toBe("… te quiero");
  expect(
    reading({ ...clip, transcript: aligned.lines }, voiceSpan(0, 90))?.tone,
  ).toBe("unknown");
});

test("la parte recortada de una petición con buena confianza no abre el micrófono", () => {
  const clip = { ...clips[1], voice: [voiceSpan(15, 40)], frames: 150 };
  const aligned = alignTranscript(
    {
      transcription: [
        timedText(500, 3000, "No me grabes.", [0.99, 0.99, 0.99]),
      ],
    },
    clip,
    true,
  );
  expect(
    canUseOriginalAudio(
      {
        ...clip,
        transcript: aligned.lines,
        reservedVoice: aligned.reservedVoice,
      },
      voiceSpan(40, 90),
    ),
  ).toBe(false);
});
test("la omisión del primer trozo afecta a toda la frase aunque el resto llegue en piezas", () => {
  const clip = { ...clips[1], voice: [voiceSpan(0, 100)] };
  const aligned = alignTranscript(
    {
      transcription: [
        timedText(0, 300, "No", [0.1]),
        timedText(300, 900, "te", [0.98]),
        timedText(900, 2050, "quiero mucho", [0.96, 0.98]),
      ],
    },
    clip,
    true,
  );
  expect(
    reading({ ...clip, transcript: aligned.lines }, voiceSpan(0, 100))?.tone,
  ).toBe("unknown");
});

test("music bridge limits short photos and approaches a measured field recording", async () => {
  const { photoRuns, bridgeCurves, bridgeGain, bridgeAudition } =
    await import("../src/music-bridge");
  const { captionProject } = await import("./caption-project");
  const clip = captionProject().catalog!.clips[0];
  const clips = [
    { ...clip, transcript: null, voice: [] },
    { ...clip, clipId: "photo", photo: true, hasAudio: false },
  ];
  const shot = (live: boolean, length: number) => ({
    clipId: live ? clip.clipId : "photo",
    inFrame: 0,
    outFrame: length,
    keepOriginalAudio: live,
  });
  const cuts = [
    shot(true, 60),
    shot(false, 45),
    shot(false, 75),
    shot(true, 60),
  ];
  const runs = photoRuns(cuts, clips);
  expect(runs).toEqual([
    { start: 60, end: 180, first: 1, after: 3, before: 0 },
  ]);
  const gain = (t: number, left = true, right = true) =>
    bridgeGain(
      bridgeCurves(runs, (i) => (i === 0 ? left : right)),
      t,
      18,
    );
  expect(gain(20)).toBe(1);
  expect(gain(65, false)).toBe(1);
  expect(gain(120)).toBeCloseTo(10 ** (-13.32 / 20), 8);
  expect(gain(161.25, false)).toBeCloseTo(10 ** (-9 / 20), 8);
  expect(gain(170, true, false)).toBe(1);
  const lead = [shot(false, 100), shot(false, 10), shot(true, 60)];
  expect(bridgeAudition(lead, photoRuns(lead, clips))).toEqual({
    frame: 50,
    shot: 0,
    offset: 50,
  });
  expect(gain(180)).toBe(1);
  const at = (frames: number, frame: number) =>
    bridgeGain(
      bridgeCurves(
        photoRuns([shot(true, 60), shot(false, frames), shot(true, 60)], clips),
        () => true,
      ),
      60 + frame,
      18,
    );
  expect(at(9, 4.5)).toBeLessThan(0.14);
  expect(at(150, 75)).toBeCloseTo(10 ** (-6.66 / 20), 8);
  expect(at(180, 90)).toBe(1);
  expect(
    bridgeGain(
      bridgeCurves(runs, () => true),
      120,
      0,
    ),
  ).toBe(1);
  expect(
    photoRuns([shot(false, 60), shot(true, 60)], clips)[0]?.before,
  ).toBeUndefined();
  for (const change of [
    { voice: null },
    { hasAudio: false },
    { transcript: [{ inFrame: 1, outFrame: 30, text: "hola" }] },
    { voice: [{ inFrame: 0, outFrame: 30 }] },
    { laughter: [{ inFrame: 10, outFrame: 30 }] },
    { reservedVoice: [{ inFrame: 10, outFrame: 20 }] },
  ]) {
    expect(photoRuns(cuts, [{ ...clips[0], ...change }, clips[1]])).toEqual([]);
  }
  expect(
    photoRuns(
      cuts.map((c, i) => ({ ...c, muteMusic: i === 2 })),
      clips,
    ),
  ).toEqual([]);
});

test("una pausa entre palabras dentro de una misma grabación continua respeta la privacidad", () => {
  const clip = { ...clips[1], voice: [voiceSpan(0, 120)] };
  const aligned = alignTranscript(
    {
      transcription: [
        timedText(200, 1000, "No me", [0.96, 0.98]),
        timedText(2700, 3200, "grabes, por favor.", [0.17, 0.4, 0.3]),
      ],
    },
    clip,
    true,
  );
  expect(aligned.lines).toHaveLength(0);
  expect(
    canUseOriginalAudio(
      {
        ...clip,
        transcript: aligned.lines,
        reservedVoice: aligned.reservedVoice,
      },
      voiceSpan(0, 120),
    ),
  ).toBe(false);
});
test("una voz reservada anterior no altera la lectura de un relato independiente", () => {
  const clip = {
    ...clips[1],
    frames: 345,
    voice: [voiceSpan(20, 60), voiceSpan(215, 310)],
  };
  const aligned = alignTranscript(
    {
      transcription: [
        timedText(800, 2100, "No me grabes.", [0.06, 0.09, 0.12]),
        timedText(
          7300,
          9850,
          "Cuando naciste salía el sol.",
          [0.96, 0.98, 0.97, 0.96, 0.97],
        ),
      ],
    },
    clip,
    true,
  );
  expect(
    reading(
      {
        ...clip,
        transcript: aligned.lines,
        reservedVoice: aligned.reservedVoice,
      },
      voiceSpan(215, 310),
    )?.tone,
  ).toBe("memory");
});

test("el final exclusivo de una reserva puede coincidir con el inicio de otra respuesta", () => {
  const clip = {
    ...clips[1],
    frames: 180,
    voice: [voiceSpan(20, 60), voiceSpan(110, 160)],
  };
  const result = alignTranscript(
    {
      transcription: [
        timedText(800, 3666, "No me grabes.", [0.08, 0.06, 0.11]),
        timedText(3667, 5300, "Ya estamos.", [0.92, 0.96]),
      ],
    },
    clip,
    true,
  );
  const scanned = {
    ...clip,
    transcript: result.lines,
    reservedVoice: result.reservedVoice,
  };
  expect(canUseOriginalAudio(scanned, voiceSpan(110, 160))).toBe(true);
  expect(canUseOriginalAudio(scanned, voiceSpan(109, 160))).toBe(false);
});

test("una coletilla descartada no transforma una broma en celebración", () => {
  const p = captionProject(null, { voice: [voiceSpan(40, 104)] });
  const audio = p.catalog!.clips[0];
  const aligned = alignTranscript(
    {
      transcription: [
        timedText(1350, 2360, "Lo logramos", [0.97, 0.99]),
        timedText(2500, 3370, "era broma", [0.11, 0.89]),
      ],
    },
    audio,
    true,
  );
  Object.assign(audio, { transcript: aligned.lines });
  const catalog = S.decodeUnknownSync(Catalog)(
    JSON.parse(JSON.stringify(p.catalog)),
  );
  expect(catalog.clips[0].transcript).toEqual([
    {
      inFrame: 40,
      outFrame: 71,
      text: "Lo logramos",
      intent: "unknown",
      omissionAfter: true,
    },
  ]);
  expect(highlights(catalog.clips[0])).toMatchObject([
    { quote: "Lo logramos …", tone: "unknown", score: null },
  ]);
  expect(
    suggestedScore(
      p.edl!.acts.map((a) => [...a]),
      catalog,
    ),
  ).toBeUndefined();
  expect(captionsFor(p).map((c) => c.text)).toEqual(["Lo logramos …"]);
});

test("la coletilla dudosa se queda en su intercambio aunque haya otra respuesta más tarde", () => {
  const clip = {
    ...clips[1],
    voice: [voiceSpan(0, 123), voiceSpan(200, 299)],
    frames: 310,
  };
  const { lines } = alignTranscript(
    {
      transcription: [
        timedText(0, 700, "Lo logramos", [0.98, 0.95]),
        timedText(2600, 3400, "tal vez", [0.04, 0.98]),
        timedText(6800, 8990, "Cuando naciste", [0.9, 0.96]),
        timedText(9000, 9650, "salió el sol", [0.99, 0.96, 0.97]),
      ],
    },
    clip,
    true,
  );
  expect(lines.map((l) => l.text)).toEqual([
    "Lo logramos",
    "Cuando naciste",
    "salió el sol",
  ]);
  expect(reading({ ...clip, transcript: lines }, clip.voice[0])).toMatchObject({
    quote: "Lo logramos …",
    tone: "unknown",
  });
  expect(reading({ ...clip, transcript: lines }, clip.voice[1])).toMatchObject({
    quote: "Cuando naciste salió el sol",
    tone: "memory",
  });
});

test("slide a continuous silent recording by time without changing the cuts", () => {
  const clip = { ...clips[0], frames: 5926 };
  const cuts = [0, 1, 2].map((i) => [
    {
      clipId: clip.clipId,
      inFrame: i * 140,
      outFrame: (i + 1) * 140,
      keepOriginalAudio: false,
      muteMusic: i === 1,
    },
  ]);
  const final = shiftRecording(cuts, clip, 5506);
  expect(
    final?.flat().map((c) => [c.inFrame, c.outFrame, c.muteMusic]),
  ).toEqual([
    [5506, 5646, false],
    [5646, 5786, true],
    [5786, 5926, false],
  ]);
  expect(cuts[0][0].inFrame).toBe(0);
  expect(shiftRecording(final!, clip, 0)).toEqual(cuts);
  expect(
    shiftRecording(final!, clip, 2115)
      ?.flat()
      .map((c) => c.inFrame),
  ).toEqual([2115, 2255, 2395]);
  for (const invalid of [-1, 0, 5507, NaN, 2.3, Infinity])
    expect(shiftRecording(cuts, clip, invalid)).toBeUndefined();
  for (const version of [
    { photo: true },
    { hasAudio: true },
    { clipId: "other" },
  ])
    expect(shiftRecording(cuts, { ...clip, ...version }, 20)).toBeUndefined();
  for (const change of [
    { inFrame: 141 },
    { outFrame: NaN },
    { inFrame: 140.5 },
    { outFrame: 272 },
    { clipId: "B" },
    { keepOriginalAudio: true },
    { cutawayPhotoId: "B" },
  ]) {
    const altered = cuts.map((a, i) =>
      i !== 1 ? a : [{ ...a[0], ...change }],
    );
    expect(shiftRecording(altered, clip, 20)).toBeUndefined();
  }
  expect(
    shiftRecording(cuts, clip, 20, {
      ...cuts[1][0],
      sourceHash: clip.sourceHash,
    }),
  ).toBeUndefined();
});

test("a quiet photographic ending never unducks the score over the final stills", async () => {
  const { closingPhotos, closingGain } = await import("../src/music-bridge");
  const { captionProject } = await import("./caption-project");
  const source = { ...captionProject(null).catalog!.clips[0], voice: [] };
  const photo = { ...source, clipId: "photo", photo: true, hasAudio: false };
  const first = {
    clipId: photo.clipId,
    inFrame: 0,
    outFrame: 100,
    keepOriginalAudio: false,
  };
  const field = {
    clipId: source.clipId,
    inFrame: 15,
    outFrame: 96,
    keepOriginalAudio: true,
  };
  const one = { ...first, outFrame: 60 },
    two = { ...first, outFrame: 59 };
  const cuts = [first, field, one, two];
  const clips = [source, photo];
  const tail = closingPhotos(cuts, clips, 18)!;
  expect(tail).toMatchObject({ before: 1, start: 181, end: 240 });
  expect(closingGain(tail, 180.99)).toBe(1);
  expect(closingGain(tail, 181)).toBeCloseTo(10 ** (-18 / 20), 9);
  expect(closingGain(tail, 210.5)).toBeCloseTo(10 ** (-14 / 20), 9);
  expect(closingGain(tail, 241)).toBeCloseTo(10 ** (-18 / 20), 9);
  expect(closingGain(undefined, 200)).toBe(1);
  // The last four seconds can already be at the closing level. A 20 dB
  // duck is still quieter than that plateau, even for a one-frame still.
  for (const length of [120, 90, 1]) {
    const late = [
      { ...first, outFrame: 519 },
      field,
      { ...two, outFrame: length },
    ];
    const plateau = closingPhotos(late, clips, 20);
    expect(plateau).toMatchObject({ start: 600, end: 600 + length, lift: 0 });
    expect(closingGain(plateau, 600)).toBeCloseTo(0.1, 10);
    expect(closingGain(plateau, 600 + length - 1)).toBeCloseTo(0.1, 10);
    expect(closingPhotos(late, clips, 18)).toBeUndefined();
  }
  for (const change of [
    { voice: null },
    { hasAudio: false },
    { transcript: [{ inFrame: 12, outFrame: 16, text: "Eh" }] },
    { voice: [{ inFrame: 95, outFrame: 97 }] },
    { laughter: [{ inFrame: 80, outFrame: 93 }] },
    { reservedVoice: [{ inFrame: 21, outFrame: 58 }] },
  ])
    expect(
      closingPhotos(cuts, [{ ...source, ...change }, photo], 18),
    ).toBeUndefined();
  for (const replacement of [
    { ...field, muteMusic: true },
    { ...field, keepOriginalAudio: false },
    { ...field, cutawayPhotoId: photo.clipId },
  ])
    expect(
      closingPhotos([first, replacement, one, two], clips, 18),
    ).toBeUndefined();
  for (const edit of [
    [first, field, { ...one, muteMusic: true }, two],
    [first, field, one, { ...two, muteMusic: true }],
    [first, field, one, { ...two, clipId: "unindexed" }],
    [first, field, one, field],
    [first, one, two],
    [first, field, { ...two, outFrame: 300 }],
    [first, field, { ...two, outFrame: 12 }],
  ])
    expect(closingPhotos(edit, clips, 18)).toBeUndefined();
  expect(closingPhotos(cuts, clips, 0)).toBeUndefined();
  expect(closingPhotos(cuts, clips, 7)).toMatchObject({ before: 1 });
  expect(
    closingPhotos(
      cuts,
      [{ ...source, voice: [{ inFrame: 96, outFrame: 110 }] }, photo],
      18,
    ),
  ).toEqual(tail);
});
