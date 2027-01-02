import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { checkBloodshot } from "../src/server/render/runtime";
import * as media from "../src/server/media/process";
import { cutawayWindow, pictureCuts } from "../src/cutaway";
import { compile } from "../src/server/editorial/bounds";
import type { Catalog, RenderPlan } from "../src/schemas/contracts";
import { tmpdir } from "node:os";
import { Effect, Layer, Exit, Cause } from "effect";
import { test, expect, vi } from "vitest";
import {
  BloodshotEngineLive,
  withEngine,
} from "../src/server/render/bloodshot";
import {
  BloodshotRenderError,
  FfmpegRenderError,
  StorageError,
  RenderEngine,
  EdlValidationError,
} from "../src/server/effect/services";
import type { Project } from "../src/schemas/commands";
const make = (): Project => ({
  id: "project",
  revision: 1,
  name: "Test",
  targetFrames: 180,
  musicId: "m",
  folderId: "f",
  engine: "bloodshot",
  updated: 0,
  excluded: [],
  run: { id: "job", stage: "qa", status: "running", progress: 40 },
});
const plan: RenderPlan = {
  width: 1920,
  height: 1080,
  musicId: "m",
  mixId: "mix",
  sources: [{ clipId: "a", sourceId: "a.mov" }],
  edl: {
    version: 1,
    revision: 1,
    fps: 30,
    durationFrames: 90,
    beatsHash: "grid",
    catalogHash: "cat",
    acts: [0, 1, 2].map((i) => [
      {
        clipId: "a",
        inFrame: i * 30,
        outFrame: i * 30 + 30,
        locked: false,
        keepOriginalAudio: false,
        cutId: String(i),
      },
    ]),
  },
};
test("both engines reject an archival audio policy mismatch before cache lookup", async () => {
  const { archivalSilence } = await import("../src/archival-silence");
  const { findRender } = await import("../src/server/render/cache");
  const signal = new AbortController().signal;
  const project = make();
  await expect(
    findRender(project, { ...plan, archivalSilence: true }, signal),
  ).rejects.toThrow(/originales sin audio/);
  await expect(
    findRender({ ...project, musicId: archivalSilence }, plan, signal),
  ).rejects.toThrow(/originales sin audio/);
});

test("a microphone edit checks room for the reference and edited mixes together", async () => {
  const files = await import("../src/server/archive/files");
  const { trackEncoder } = await import("../src/server/render/ffmpeg");
  const volume = vi.spyOn(files, "volumeSpace").mockResolvedValue({
    known: true,
    available: 1152000n,
  });
  const ff = vi
    .spyOn(media, "ff")
    .mockResolvedValue({ out: "", err: "max_volume: -12 dB" });
  const edl: RenderPlan["edl"] = {
    ...plan.edl,
    acts: [
      [
        {
          ...plan.edl.acts[0][0],
          keepOriginalAudio: true,
          originalReduction: 6,
        },
      ],
      ...plan.edl.acts.slice(1),
    ],
  };
  try {
    await expect(
      trackEncoder(make(), tmpdir())(
        { ...plan, edl },
        join(tmpdir(), "unused.m4a"),
        new AbortController().signal,
      ),
    ).rejects.toMatchObject({
      shortfall: {
        purpose: "mix",
        neededBytes: 2304000,
        availableBytes: 1152000,
      },
    });
    // Only the source-level meter ran.
    expect(ff).toHaveBeenCalledTimes(1);
    expect(ff.mock.calls[0][0]).toContain("volumedetect");
  } finally {
    ff.mockRestore();
    volume.mockRestore();
  }
});

test.each(["still", "render"])(
  "repite muestras, limpia temporales y conserva el plan tras fallo en %s",
  async (phase) => {
    const p = make();
    const calls: string[] = [];
    let isolated = "";
    const fake = (name: string) =>
      Layer.succeed(RenderEngine)({
        still: (input, frame) =>
          Effect.suspend(() => {
            expect(input).toBe(plan);
            expect(frame).toBe(15);
            calls.push(name + " still");
            if (name === "ffmpeg") expect(existsSync(isolated)).toBe(false);
            if (name === "bloodshot" && phase === "still")
              return Effect.fail(new BloodshotRenderError({ reason: phase }));
            return Effect.succeed(name + ".jpg");
          }),
        render: (input) =>
          Effect.suspend(() => {
            expect(input).toBe(plan);
            calls.push(name + " render");
            return name === "bloodshot"
              ? Effect.fail(new BloodshotRenderError({ reason: phase }))
              : Effect.succeed("final.mp4");
          }),
      });
    const result = await Effect.runPromise(
      withEngine(
        p,
        tmpdir(),
        () =>
          Effect.gen(function* () {
            const engine = yield* RenderEngine;
            const still = yield* engine.still(plan, 15);
            return { still, output: yield* engine.render(plan) };
          }),
        {
          bloodshot: (_, dir) => {
            isolated = dir;
            return fake("bloodshot");
          },
          ffmpeg: () => fake("ffmpeg"),
        },
      ),
    );
    expect(result).toEqual({ still: "ffmpeg.jpg", output: "final.mp4" });
    expect(calls).toEqual([
      "bloodshot still",
      ...(phase === "render" ? ["bloodshot render"] : []),
      "ffmpeg still",
      "ffmpeg render",
    ]);
    expect(p.run).toMatchObject({ effective: "ffmpeg", fallback: phase });
  },
);
test("no absorbe errores de almacenamiento", async () => {
  const p = make();
  await expect(
    Effect.runPromise(
      withEngine(p, tmpdir(), () =>
        Effect.fail(new StorageError({ reason: "disk" })),
      ),
    ),
  ).rejects.toMatchObject({ _tag: "StorageError" });
  expect(p.run.fallback).toBeUndefined();
});
test("conserva ambos diagnósticos", async () => {
  const p = make();
  await expect(
    Effect.runPromise(
      withEngine(p, tmpdir(), (name) =>
        Effect.fail(
          name === "bloodshot"
            ? new BloodshotRenderError({ reason: "first" })
            : new FfmpegRenderError({ reason: "second" }),
        ),
      ),
    ),
  ).rejects.toMatchObject({ _tag: "FfmpegRenderError", reason: "second" });
  expect(p.run.fallback).toBe("first");
});

test("cancelar el intento no arranca FFmpeg", async () => {
  const p = make();
  const attempts: string[] = [];
  const exit = await Effect.runPromiseExit(
    withEngine(p, tmpdir(), (name) => {
      attempts.push(name);
      return Effect.interrupt;
    }),
  );
  expect(Exit.isFailure(exit) && Cause.hasInterrupts(exit.cause)).toBe(true);
  expect(attempts).toEqual(["bloodshot"]);
  expect(p.run.fallback).toBeUndefined();
});
test.each([new EdlValidationError({ reason: "EDL" }), new Error("QA")])(
  "propaga el error %s sin cambiar de motor",
  async (error) => {
    const p = make();
    await expect(
      Effect.runPromise(withEngine(p, tmpdir(), () => Effect.fail(error))),
    ).rejects.toBe(error);
    expect(p.run.effective).toBe("bloodshot");
    expect(p.run.fallback).toBeUndefined();
  },
);
test("el selector exige activación y la versión exacta", async () => {
  const exec = vi
    .spyOn(media, "execute")
    .mockResolvedValue({ out: "bloodshot 0.1.1-beta", err: "" });
  try {
    vi.stubEnv("BLOODSHOT_ENABLED", "false");
    expect(await checkBloodshot()).toMatch(/desactivado/);
    expect(exec).not.toHaveBeenCalled();
    vi.stubEnv("BLOODSHOT_ENABLED", "true");
    expect(await checkBloodshot()).toMatch(/0\.1\.1/);
    exec.mockResolvedValue({ out: "bloodshot 0.1.1\n", err: "" });
    expect(await checkBloodshot()).toBeUndefined();
    exec.mockRejectedValue(new Error("/private/bin"));
    expect(await checkBloodshot()).not.toContain("/private");
  } finally {
    exec.mockRestore();
    vi.unstubAllEnvs();
  }
});

test.each([
  { phase: "still", known: true },
  { phase: "render", known: true },
  { phase: "still", known: false },
] as const)(
  "diagnostica el fallo de la CLI en $phase (conocido: $known)",
  async ({ phase, known }) => {
    const tmp = mkdtempSync(join(tmpdir(), "heirloom-bloodshot-"));
    const bin = join(tmp, "bloodshot");
    const privatePath = "/private/album.mov";
    const message =
      `ffmpeg exited 8: Error applying option '${known ? "reset_sar" : "unknown"}' to filter 'scale': Option not found\n` +
      `Failed to open ${privatePath}`;
    writeFileSync(
      bin,
      `#!/usr/bin/env node
const fs = require("node:fs");
const [command, action, path] = process.argv.slice(2);
if (command === "--version") {
  console.log("bloodshot 0.1.1");
} else if (action === "validate") {
  const project = JSON.parse(fs.readFileSync(path, "utf8"));
  const last = project.clips.at(-1);
  console.log(JSON.stringify({
    ok: true, frames: last.at + last.duration, rate: project.rate,
    size: project.size, clips: project.clips.length, revision: "a".repeat(64),
  }));
} else {
  console.log(JSON.stringify({ ok: false, code: "failed", message: ${JSON.stringify(message)} }));
  process.exitCode = 2;
}
`,
      { mode: 0o700 },
    );
    const ff = vi
      .spyOn(media, "ff")
      .mockResolvedValue({ out: "ffmpeg version 7.1.5", err: "" });
    vi.stubEnv("BLOODSHOT_ENABLED", "true");
    vi.stubEnv("BLOODSHOT_PATH", bin);
    try {
      await expect(media.execute(bin, ["project", phase])).rejects.toThrow(
        "Error de procesamiento multimedia.",
      );
      const p = make();
      const result = await Effect.runPromise(
        withEngine(
          p,
          tmp,
          () =>
            Effect.gen(function* () {
              const engine = yield* RenderEngine;
              const operation =
                phase === "still"
                  ? engine.still(plan, 15)
                  : engine.render(plan);
              return yield* operation;
            }),
          {
            bloodshot: BloodshotEngineLive,
            ffmpeg: () =>
              Layer.succeed(RenderEngine)({
                still: () => Effect.succeed("fallback"),
                render: () => Effect.succeed("fallback"),
              }),
          },
        ),
      );
      expect(result).toBe("fallback");
      expect(p.run.effective).toBe("ffmpeg");
      expect(p.run.fallback).toBe(
        known
          ? "Configura FFmpeg 8 o posterior en el PATH del lanzador de Bloodshot."
          : "Falló una muestra de Bloodshot.",
      );
      expect(p.run.fallback).not.toContain(privatePath);
    } finally {
      vi.unstubAllEnvs();
      ff.mockRestore();
      rmSync(tmp, { recursive: true, force: true });
    }
  },
);

test("la sonda conserva el índice AAC aunque APAC vaya primero", () => {
  const aac = {
    codec_type: "audio",
    codec_name: "aac",
    index: 3,
  } as media.Track;
  const apac = {
    codec_type: "audio",
    codec_name: "unknown",
    codec_tag_string: "apac",
    index: 1,
    disposition: { attached_pic: 0, default: 1 },
  } as media.Track;
  expect(media.chooseAudio([apac, aac])).toEqual(aac);
  expect(media.chooseAudio([aac, apac])).toEqual(aac);
  expect(media.chooseAudio([apac])).toBeUndefined();
  expect(media.chooseAudio([{ ...apac, codec_name: "aac" }, aac])).toEqual(aac);
});
test("la pista de audio predeterminada tiene prioridad sobre AAC alternativo", () => {
  const aac = {
    codec_type: "audio",
    codec_name: "aac",
    index: 3,
  } as media.Track;
  const pcm = {
    codec_type: "audio",
    codec_name: "pcm_s16le",
    index: 1,
  } as media.Track;
  const principal = { ...pcm, disposition: { attached_pic: 0, default: 1 } };
  const aacPrincipal = { ...aac, disposition: principal.disposition };
  expect(media.chooseAudio([aac, principal])).toEqual(principal);
  expect(media.chooseAudio([principal, aac])).toEqual(principal);
  expect(media.chooseAudio([principal, aacPrincipal])).toEqual(aacPrincipal);
  expect(media.chooseAudio([pcm, aac])).toEqual(aac);
  expect(media.chooseAudio([pcm])).toEqual(pcm);
});
test("HLG y PQ requieren matriz y primarias conocidas", async () => {
  const { colorFilter } = await import("../src/server/media/normalize");
  for (const color_transfer of ["arib-std-b67", "smpte2084"]) {
    expect(() => colorFilter({ color_transfer } as media.Track)).toThrow("HDR");
    expect(
      colorFilter({
        color_transfer,
        color_primaries: "bt2020",
        color_space: "bt2020nc",
      } as media.Track),
    ).toContain("tonemap=");
  }
});

const recording = {
  clipId: "a",
  sourceHash: "hash",
  frames: 600,
  hasAudio: true,
  proxyId: "a.mp4",
  keyframeIds: ["1", "2", "3"],
  description: "Relato",
  transcript: null,
  voice: [{ inFrame: 51, outFrame: 117 }],
  laughter: null,
  emotionScore: null,
  visualQuality: null,
};
const catalog: Catalog = {
  version: 1,
  fps: 30,
  projectId: "project",
  targetFrames: 150,
  clips: [
    recording,
    {
      ...recording,
      clipId: "still",
      frames: 39,
      photo: true,
      hasAudio: false,
      voice: null,
    },
    {
      ...recording,
      clipId: "short",
      frames: 29,
      photo: true,
      hasAudio: false,
      voice: null,
    },
  ],
};
const take = {
  clipId: "a",
  inFrame: 40,
  outFrame: 130,
  keepOriginalAudio: true,
  cutawayPhotoId: "still",
};
function draft(cut: typeof take) {
  return {
    acts: [
      [{ clipId: "a", inFrame: 0, outFrame: 30, keepOriginalAudio: true }],
      [cut],
      [{ clipId: "a", inFrame: 140, outFrame: 170, keepOriginalAudio: true }],
    ],
  };
}

test("la foto centrada dura de 1 a 4 s, con al menos medio segundo a cada lado", () => {
  expect(cutawayWindow({ ...take, outFrame: 100 })).toEqual({
    start: 15,
    end: 45,
  });
  expect(cutawayWindow({ ...take, outFrame: 101 })).toEqual({
    start: 15,
    end: 45,
  });
  expect(cutawayWindow({ ...take, outFrame: 340 })).toEqual({
    start: 90,
    end: 210,
  });
  expect(cutawayWindow(take, 39)).toEqual({ start: 25, end: 64 });
  expect(cutawayWindow(plan.edl.acts[0][0])).toBeNull();
});

test.each([
  { cutawayPhotoId: "missing" },
  { cutawayPhotoId: "a" },
  { cutawayPhotoId: "short" },
  { outFrame: 99 },
  { keepOriginalAudio: false },
  { clipId: "still", inFrame: 0, outFrame: 39 },
])("rechaza una foto incompatible con la toma %j", (change) => {
  expect(() => compile(draft({ ...take, ...change }), catalog, 1)).toThrow(
    EdlValidationError,
  );
});

test("divide la imagen, conserva la voz en un solo tramo y vuelve al cuadro correcto", () => {
  const edl = compile(draft(take), catalog, 1);
  const cuts = edl.acts.flat();
  expect(cuts[1]).toMatchObject(take);
  const original = structuredClone(cuts);
  const sources = [
    ...plan.sources,
    { clipId: "still", sourceId: "still.mov", photoFrames: 39 },
  ];
  expect(
    pictureCuts(cuts, sources).map((x) => [
      x.cutId,
      x.clipId,
      x.inFrame,
      x.outFrame,
    ]),
  ).toEqual([
    ["0-0", "a", 0, 30],
    ["1-0", "a", 40, 65],
    ["1-0", "still", 0, 39],
    ["1-0", "a", 104, 130],
    ["2-0", "a", 140, 170],
  ]);
  expect(cuts).toEqual(original);
  expect(() => pictureCuts(cuts, plan.sources)).toThrow();
});
