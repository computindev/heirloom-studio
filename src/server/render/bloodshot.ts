import { pictureCuts } from "../../cutaway";
import { findRender, sampleHit, sampleInput } from "./cache";
import { Effect, Layer } from "effect";
import { existsSync, renameSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { relative, join } from "node:path";
import type { RenderPlan } from "../../schemas/contracts";
import type { Project } from "../../schemas/commands";
import { artifact, atomic } from "../jobs/db";
import { hash } from "../editorial/bounds";
import { bloodshotBin, bloodshotVersion, checkBloodshot } from "./runtime";
import { execute, ff, isStorageFailure } from "../media/process";
import {
  BloodshotRenderError,
  RenderEngine,
  StorageError,
} from "../effect/services";
import { FfmpegEngineLive } from "./ffmpeg";

const bloodshotFailure = {
  classifyFailure(stdout: string) {
    let receipt;
    try {
      receipt = JSON.parse(stdout);
    } catch {
      return;
    }
    if (
      receipt?.ok === false &&
      receipt.code === "failed" &&
      typeof receipt.message === "string" &&
      /^ffmpeg exited \d+: Error applying option 'reset_sar' to filter 'scale': Option not found(?:\r?\n|$)/.test(
        receipt.message,
      )
    )
      return new BloodshotRenderError({
        reason:
          "Configura FFmpeg 8 o posterior en el PATH del lanzador de Bloodshot.",
      });
  },
};

export function projectJson(plan: RenderPlan, dir: string, p: Project) {
  let at = 0;
  const media = Object.fromEntries(
    plan.sources.map((x) => [
      "src" + x.clipId,
      relative(dir, artifact(p, x.sourceId)),
    ]),
  );
  const clips = pictureCuts(plan.edl.acts.flat(), plan.sources).map((x, i) => {
    const duration = x.outFrame - x.inFrame;
    const c = {
      id: "clip" + (i + 1),
      src: "src" + x.clipId,
      track: 0,
      at,
      in: x.inFrame,
      duration,
    };
    at += duration;
    return c;
  });
  return {
    version: 1,
    size: [plan.width, plan.height],
    rate: "30",
    media,
    clips,
  };
}
export function BloodshotEngineLive(p: Project, tmp: string) {
  const bin = bloodshotBin();
  const picture = join(tmp, "picture.mp4");
  const validated = new Map<string, Promise<string>>();
  let checked: Promise<string | undefined> | undefined;
  const checkReceipt = (
    raw: string,
    plan: RenderPlan,
    path: string,
    revision: string,
    frame?: number,
  ) => {
    const info = JSON.parse(raw);
    const start = frame ?? 0;
    const length = frame === undefined ? plan.edl.durationFrames : 1;
    if (
      info.ok !== true ||
      info.revision !== revision ||
      info.frames !== length ||
      info.range?.[0] !== start ||
      info.range?.[1] !== start + length ||
      info.size?.[0] !== plan.width ||
      info.size?.[1] !== plan.height ||
      info.rate !== "30" ||
      info.codec !== (frame === undefined ? "h264" : "png") ||
      typeof info.engine !== "string" ||
      !/^[a-z0-9_-]{1,40}$/i.test(info.engine) ||
      !info.bytes ||
      statSync(path).size !== info.bytes
    )
      throw Error("receipt");
    return info.engine as string;
  };
  const run = (plan: RenderPlan, frame?: number) =>
    Effect.tryPromise({
      try: async (signal) => {
        let document = projectJson(plan, tmp, p);
        let expected = plan.edl.durationFrames;
        let localFrame = frame;
        // Cuts occupy a single track with no temporal overlap. An isolated
        // still uses the same source interval without probing the other clips.
        if (frame !== undefined) {
          const cut = document.clips.find(
            (c) => c.at <= frame && frame < c.at + c.duration,
          );
          if (!cut) throw Error("Frame fuera de rango");
          expected = cut.duration;
          localFrame = frame - cut.at;
          document = {
            ...document,
            media: { [cut.src]: document.media[cut.src] },
            clips: [{ ...cut, id: "clip1", at: 0 }],
          };
        }
        const key = hash(document);
        const project = join(tmp, key + ".json");
        const reason = await (checked ??= checkBloodshot(signal));
        if (reason) throw new BloodshotRenderError({ reason });
        p.run.engineVersion = bloodshotVersion;
        let result = validated.get(key);
        if (!result) {
          result = (async () => {
            atomic(project, document);
            const info = JSON.parse(
              (await execute(bin, ["project", "validate", project], signal))
                .out,
            );
            if (
              info.ok !== true ||
              info.frames !== expected ||
              info.rate !== "30" ||
              info.size?.[0] !== plan.width ||
              info.size?.[1] !== plan.height ||
              info.clips !== document.clips.length ||
              !/^[0-9a-f]{64}$/.test(info.revision)
            )
              throw Error("project");
            return String(info.revision);
          })();
          validated.set(key, result);
        }
        const revision = await result;
        if (localFrame !== undefined) {
          const clipId = document.clips[0].src.slice(3);
          const source = plan.sources.find((c) => c.clipId === clipId)!;
          const id =
            hash([
              "bloodshot-still-v3",
              ...sampleInput(p, clipId, source.sourceId),
              bloodshotVersion,
              revision,
              localFrame,
            ]) + ".jpg";
          if (!sampleHit(p, existsSync(artifact(p, id)))) {
            const png = join(tmp, id + ".png");
            const shot = await execute(
              bin,
              [
                "project",
                "still",
                project,
                "--at",
                "f" + localFrame,
                "-o",
                png,
              ],
              signal,
              bloodshotFailure,
            );
            checkReceipt(shot.out, plan, png, revision, localFrame);
            await ff(
              ["-i", png, "-frames:v", "1", "-q:v", "3", join(tmp, id)],
              signal,
            );
            renameSync(join(tmp, id), artifact(p, id));
          }
          return id;
        }
        const cached = await findRender(p, plan, signal);
        if (cached) return cached;
        const receipt = await execute(
          bin,
          [
            "project",
            "render",
            project,
            "--no-audio",
            "--codec",
            "h264",
            "-o",
            picture,
          ],
          signal,
          bloodshotFailure,
        );
        p.run.backend = checkReceipt(receipt.out, plan, picture, revision);
        return picture;
      },
      catch: (e) => {
        if (e instanceof BloodshotRenderError) return e;
        if (isStorageFailure(e))
          return new StorageError({ reason: "Error de almacenamiento." });
        const reason = !validated.size
          ? "No se pudo validar el proyecto de Bloodshot."
          : frame === undefined
            ? "Falló el render de Bloodshot."
            : "Falló una muestra de Bloodshot.";
        return new BloodshotRenderError({ reason });
      },
    });
  return Layer.succeed(RenderEngine)({
    still: (plan, f) => run(plan, f),
    render: (plan) =>
      run(plan).pipe(
        Effect.flatMap((value) =>
          value !== picture
            ? Effect.succeed(value)
            : Effect.gen(function* () {
                return yield* (yield* RenderEngine).render(plan);
              }).pipe(Effect.provide(FfmpegEngineLive(p, tmp, picture))),
        ),
      ),
  });
}
export function withEngine<A, E>(
  p: Project,
  tmp: string,
  task: (
    name: "bloodshot" | "ffmpeg",
  ) => Effect.Effect<A, E | BloodshotRenderError, RenderEngine>,
  engines = { ffmpeg: FfmpegEngineLive, bloodshot: BloodshotEngineLive },
) {
  p.run.fallback = undefined;
  p.run.reuse = undefined;
  p.run.renderKey = undefined;
  p.run.stillCount = 0;
  p.run.stillHits = 0;
  p.run.engineVersion = undefined;
  p.run.backend = undefined;
  const ffmpeg = () => {
    p.run.engineVersion = undefined;
    p.run.backend = undefined;
    p.run.effective = "ffmpeg";
    return task("ffmpeg").pipe(Effect.provide(engines.ffmpeg(p, tmp)));
  };
  if (p.engine !== "bloodshot") return ffmpeg();
  p.run.effective = "bloodshot";
  const attempt = Effect.scoped(
    Effect.gen(function* () {
      const isolated = yield* Effect.acquireRelease(
        Effect.try({
          try: () => mkdtempSync(join(tmp, "bloodshot-")),
          catch: () =>
            new StorageError({ reason: "No se pudo preparar el render." }),
        }),
        (dir) =>
          Effect.sync(() => rmSync(dir, { recursive: true, force: true })),
      );
      return yield* task("bloodshot").pipe(
        Effect.provide(engines.bloodshot(p, isolated)),
      );
    }),
  );
  return attempt.pipe(
    Effect.catchTag("BloodshotRenderError", (err) => {
      p.run.fallback = (err as BloodshotRenderError).reason;
      p.run.stillCount = 0;
      p.run.stillHits = 0;
      return ffmpeg();
    }),
  );
}
