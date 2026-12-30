import { test, expect } from "vitest";
import { fixture } from "./fixtures";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { rmSync } from "node:fs";
test.skipIf(process.env.BLOODSHOT_ENABLED !== "true")(
  "Bloodshot 0.1.1 real y paridad de cortes con FFmpeg",
  async () => {
    const env = fixture();
    Object.assign(process.env, env, { RENDER_ENGINE: "ffmpeg" });
    const { command, get, claim, sources, mediaFile } =
      await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { folders, music } = sources();
    const { projectId } = command({
      action: "create",
      name: "Comparación",
      targetFrames: 180,
      folderId: folders[0].id,
      musicId: music[0].id,
      commandId: "create",
    });
    await processJob(claim()!);
    const a = get(projectId);
    expect(a.output?.frames).toBe(180);
    command({
      action: "render",
      projectId,
      commandId: "bs",
      expectedRevision: 1,
      engine: "bloodshot",
    });
    await processJob(claim()!);
    const b = get(projectId);
    expect(b.run.status, b.run.error).toBe("succeeded");
    expect(b.run.effective, b.run.fallback).toBe("bloodshot");
    expect(b.qa?.checks.length).toBe(9);
    expect(b.qa?.final?.passed).toBe(true);
    expect(b.output?.frames).toBe(180);
    expect(b.qa?.final?.lufs).toBeCloseTo(a.qa!.final!.lufs!, 1);
    const frames = (path: string) =>
      execFileSync(
        "ffmpeg",
        [
          "-loglevel",
          "error",
          "-i",
          path,
          "-vf",
          "scale=64:36,format=rgb24",
          "-f",
          "rawvideo",
          "-",
        ],
        { maxBuffer: 2000000 },
      );
    const one = frames(mediaFile(a, a.output!.id)!),
      two = frames(mediaFile(b, b.output!.id)!);
    const bytes = 64 * 36 * 3;
    for (const index of [0, 30, 59, 60, 90, 119, 120, 150, 179]) {
      const still = frames(
        mediaFile(b, b.qa!.checks.find((c) => c.frame === index)!.stillId)!,
      );
      let diff = 0,
        vsStill = 0;
      for (let k = 0; k < bytes; k++) {
        const pos = index * bytes + k;
        diff += Math.abs(one[pos] - two[pos]);
        vsStill += Math.abs(still[k] - two[pos]);
      }
      expect(diff / bytes).toBeLessThan(8);
      expect(vsStill / bytes).toBeLessThan(10);
    }
    rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
  },
  240000,
);
