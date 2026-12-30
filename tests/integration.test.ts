import { test, expect } from "vitest";
import { fixture } from "./fixtures";
import { join, dirname } from "node:path";
import { statSync, rmSync } from "node:fs";
test("FFmpeg, recuperación de reserva, cancelación, QA y publicación", async () => {
  const env = fixture();
  Object.assign(process.env, env);
  const { claim, sources, get, command, update, folder, mediaFile } =
    await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { folders, music } = sources();
  const order = {
    commandId: "c",
    action: "create",
    name: "Vídeo",
    folderId: folders[0].id,
    musicId: music[0].id,
    targetFrames: 180,
  };
  const receipt = command(order);
  expect(command(order)).toEqual(receipt);
  expect(() => command({ ...order, name: "Cambio" })).toThrow();
  const first = claim()!;
  expect(claim()).toBeUndefined();
  const base = { projectId: first.id, expectedRevision: 1 };
  command({ ...base, action: "cancel", commandId: "cancel" });
  expect(update(first, "succeeded")).toBe(false);
  command({ ...base, action: "retry", commandId: "again" });
  const job = claim()!;
  await processJob(job);
  const p = get(job.id);
  expect(p.run.status, p.run.error).toBe("succeeded");
  expect(p.excluded).toHaveLength(2);
  expect(p.qa?.checks).toHaveLength(9);
  expect(p.qa?.final).toMatchObject({
    width: 1920,
    height: 1080,
    frames: 180,
    passed: true,
  });
  const dest = join(folder(p), "output/final.mp4");
  expect(statSync(dest).ino).toBe(statSync(mediaFile(p, p.output!.id)!).ino);
  command({ ...base, action: "render", commandId: "rerun" });
  const old = claim()!;
  const edit = {
    ...base,
    commandId: "cut",
    action: "edit",
    cutId: "1-0",
    change: { op: "audio", keep: false },
  };
  command(edit);
  expect(() => command({ ...edit, commandId: "stale" })).toThrow();
  expect(update(old, "succeeded")).toBe(false);
  expect(get(p.id).output?.revision).toBe(1);
  const revised = claim()!;
  await processJob(revised);
  expect(get(p.id).output?.revision).toBe(2);
  expect(get(p.id).qa?.final?.sha256).not.toBe(p.qa?.final?.sha256);
  command({
    projectId: p.id,
    expectedRevision: 2,
    action: "direct",
    commandId: "director",
  });
  await processJob(claim()!);
  expect(get(p.id).proposal?.revision).toBe(3);
  expect(get(p.id).edl?.revision).toBe(2);
  command({
    projectId: p.id,
    expectedRevision: 2,
    action: "discard",
    commandId: "discard",
  });
  expect(get(p.id).proposal).toBeUndefined();
  command({
    projectId: p.id,
    expectedRevision: 2,
    action: "render",
    engine: "bloodshot",
    commandId: "fallback",
  });
  const binary = process.env.BLOODSHOT_PATH;
  process.env.BLOODSHOT_PATH = join(env.WORKSPACE_ROOT, "missing");
  await processJob(claim()!);
  if (binary) process.env.BLOODSHOT_PATH = binary;
  expect(get(p.id).run.effective).toBe("ffmpeg");
  expect(get(p.id).run.fallback).toBeTruthy();
  rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
});
