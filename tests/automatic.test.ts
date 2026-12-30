import { test, expect } from "vitest";
import { fixture } from "./fixtures";
import { execFileSync } from "node:child_process";
import { join, dirname } from "node:path";
import { rmSync } from "node:fs";
test("10 clips reales y 2 descartes, IA simulada, edición sin reindexar", async () => {
  const env = fixture();
  Object.assign(process.env, env);
  for (let i = 0; i < 8; i++)
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=160x90:r=30:d=2",
      "-metadata",
      "title=fixture" + i,
      join(env.IMPORT_ROOT, "Prueba", "X" + i + ".mp4"),
    ]);
  const { claim, sources, get, command } =
    await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { folders, music } = sources();
  const req = {
    commandId: "demo",
    action: "create",
    name: "Test",
    folderId: folders[0].id,
    musicId: music[0].id,
    targetFrames: 200,
    mode: "automatic",
  };
  expect(() => command(req)).toThrow();
  const { projectId } = command({ ...req, mode: "fixture" });
  await processJob(claim()!);
  const p = get(projectId);
  expect(p.run.status, p.run.error).toBe("succeeded");
  expect(p.catalog?.clips).toHaveLength(10);
  expect(p.excluded).toHaveLength(2);
  expect(p.usage?.length).toBe(12);
  command({
    commandId: "audio",
    action: "edit",
    expectedRevision: 1,
    projectId,
    cutId: "0-0",
    change: { op: "shorten", frames: 2 },
  });
  await processJob(claim()!);
  const next = get(projectId);
  expect(next.output?.frames, next.run.error).toBe(198);
  expect(next.usage).toEqual(p.usage);
  rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
}, 240000);
