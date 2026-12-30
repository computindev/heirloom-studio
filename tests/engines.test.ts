import { Effect } from "effect";
import { test, expect } from "vitest";
import { withEngine } from "../src/server/render/bloodshot";
import {
  BloodshotRenderError,
  FfmpegRenderError,
  StorageError,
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
test.each(["still", "render"])(
  "cambia de motor al fallar %s",
  async (phase) => {
    const p = make(),
      attempts: string[] = [];
    const result = await Effect.runPromise(
      withEngine(p, "unused", (engine) => {
        attempts.push(engine);
        return engine === "bloodshot"
          ? Effect.fail(new BloodshotRenderError({ reason: phase }))
          : Effect.succeed("final");
      }),
    );
    expect(result).toBe("final");
    expect(attempts).toEqual(["bloodshot", "ffmpeg"]);
    expect(p.run).toMatchObject({ effective: "ffmpeg", fallback: phase });
  },
);
test("no absorbe errores de almacenamiento", async () => {
  const p = make();
  await expect(
    Effect.runPromise(
      withEngine(p, "unused", () =>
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
      withEngine(p, "unused", (name) =>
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
