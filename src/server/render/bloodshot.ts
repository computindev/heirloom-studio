import { Effect, Layer } from "effect";
import { existsSync, renameSync } from "node:fs";
import { relative, join } from "node:path";
import type { RenderPlan } from "../../schemas/contracts";
import type { Project } from "../../schemas/commands";
import { artifact, atomic } from "../jobs/db";
import { hash } from "../editorial/bounds";
import { execute, ff } from "../media/process";
import {
  BloodshotRenderError,
  RenderEngine,
  StorageError,
} from "../effect/services";
import { FfmpegEngineLive } from "./ffmpeg";

export function projectJson(plan: RenderPlan, dir: string, p: Project) {
  let at = 0;
  const media = Object.fromEntries(
    plan.sources.map((x) => [
      "src" + x.clipId,
      relative(dir, artifact(p, x.sourceId)),
    ]),
  );
  const clips = plan.edl.acts.flat().map((x, i) => {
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
  return { version: 1, size: [1920, 1080], rate: "30", media, clips };
}
export function BloodshotEngineLive(p: Project, tmp: string) {
  const bin = process.env.BLOODSHOT_PATH || "bloodshot";
  const picture = join(tmp, "picture.mp4");
  let checked = false;
  const run = (plan: RenderPlan, frame?: number) =>
    Effect.tryPromise({
      try: async (signal) => {
        if (process.env.BLOODSHOT_ENABLED !== "true")
          throw new Error("disabled");
        if (!checked) {
          const version = await execute(bin, ["--version"], signal);
          if (!/\b0\.1\.1\b/.test(version.out + version.err))
            throw new Error("version");
          checked = true;
        }
        const project = join(tmp, "bloodshot.json");
        atomic(project, projectJson(plan, tmp, p));
        if (frame !== undefined) {
          const id = hash(["bloodshot-0.1.1", plan.edl.acts, frame]) + ".jpg";
          if (!existsSync(artifact(p, id))) {
            const png = join(tmp, id + ".png");
            await execute(
              bin,
              ["project", "still", project, "--at", "f" + frame, "-o", png],
              signal,
            );
            await ff(
              ["-i", png, "-frames:v", "1", "-q:v", "3", join(tmp, id)],
              signal,
            );
            renameSync(join(tmp, id), artifact(p, id));
          }
          return id;
        }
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
        );
        const info = JSON.parse(receipt.out);
        if (!info.ok || info.frames !== plan.edl.durationFrames)
          throw Error("receipt");
        p.run.backend = String(info.engine);
        return picture;
      },
      catch: (e) => {
        if (
          e instanceof Error &&
          "code" in e &&
          ["ENOSPC", "EACCES", "EROFS"].includes(String(e.code))
        )
          return new StorageError({ reason: "Error de almacenamiento." });
        const reason =
          e instanceof Error && e.message === "version"
            ? "Se requiere Bloodshot 0.1.1."
            : !checked
              ? "Bloodshot no disponible."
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
        Effect.flatMap(() =>
          Effect.gen(function* () {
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
) {
  const ffmpeg = () => {
    p.run.effective = "ffmpeg";
    return task("ffmpeg").pipe(Effect.provide(FfmpegEngineLive(p, tmp)));
  };
  if (p.engine !== "bloodshot") return ffmpeg();
  p.run.effective = "bloodshot";
  return task("bloodshot").pipe(
    Effect.provide(BloodshotEngineLive(p, tmp)),
    Effect.catchTag("BloodshotRenderError", (err) => {
      p.run.fallback = (err as BloodshotRenderError).reason;
      return ffmpeg();
    }),
  );
}
