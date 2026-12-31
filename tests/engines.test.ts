import { existsSync } from "node:fs";
import { checkBloodshot } from "../src/server/render/runtime";
import * as media from "../src/server/media/process";
import type { RenderPlan } from "../src/schemas/contracts";
import { tmpdir } from "node:os";
import { Effect, Layer, Exit, Cause } from "effect";
import { test, expect, vi } from "vitest";
import { withEngine } from "../src/server/render/bloodshot";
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
  } as media.Track;
  expect(media.chooseAudio([apac, aac])).toEqual(aac);
  expect(media.chooseAudio([aac, apac])).toEqual(aac);
  expect(media.chooseAudio([apac])).toBeUndefined();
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
