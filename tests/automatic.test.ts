import { test, expect, vi } from "vitest";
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
  const visual = await import("../src/server/media/visual");
  // Force a reproducible improvement to exercise the single-pass adjustment.
  const assess = vi
    .spyOn(visual, "assess")
    .mockResolvedValue({ status: "pass", reason: "Nítido" })
    .mockResolvedValueOnce({ status: "review", reason: "Desenfoque 16" });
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
  expect(p.usage?.filter((x) => x.stage === "vision")).toHaveLength(10);
  expect(p.qa?.adjustment).toEqual({
    cutId: "0-0",
    beforeIn: 0,
    afterIn: 6,
    warningsBefore: 1,
    warningsAfter: 0,
  });
  expect(assess).toHaveBeenCalledTimes(63);
  assess.mockRestore();
  expect(p.catalog?.clips[1].laughter).toEqual([{ inFrame: 27, outFrame: 42 }]);
  const { probe } = await import("../src/server/media/process");
  const { artifact } = await import("../src/server/jobs/db");
  const proxy = await probe(artifact(p, p.catalog!.clips[1].proxyId));
  expect(proxy.audio?.codec_name).toBe("aac");
  expect(proxy.video?.height).toBe(480);
  expect(p.evidence?.[p.catalog!.clips[1].clipId]).toMatchObject({
    sampling: "rgb-sample-delta-v1",
    provider: "fixture",
    audioModel: "fixture-audio",
  });
  expect(p.qa?.final?.passed).toBe(true);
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
  expect(next.timings).not.toHaveProperty("Indexando clips");
  expect(next.catalog).toEqual(p.catalog);
  expect(next.edl?.acts.flat().slice(1)).toEqual(p.edl?.acts.flat().slice(1));
  expect(next.qa?.adjusted).toBe(false);
  expect(next.qa?.final?.passed).toBe(true);
  expect(next.qa?.final?.sha256).not.toBe(p.qa?.final?.sha256);
  rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
}, 240000);
