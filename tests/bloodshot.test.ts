import "dotenv/config";
import { test, expect } from "vitest";
import { fixture } from "./fixtures";
import { join, dirname } from "node:path";
import { execFileSync } from "node:child_process";
import { readFileSync, rmSync, readdirSync } from "node:fs";
import type { Project } from "../src/schemas/commands";

const bytes = 64 * 36 * 3;
function decode(path: string, audio = false) {
  return execFileSync(
    "ffmpeg",
    [
      "-loglevel",
      "error",
      "-i",
      path,
      ...(audio
        ? ["-vn", "-ac", "2", "-ar", "48000", "-f", "s16le"]
        : ["-an", "-vf", "scale=64:36,format=rgb24", "-f", "rawvideo"]),
      "-",
    ],
    { maxBuffer: 4_000_000 },
  );
}
function difference(a: Buffer, b: Buffer, index: number, other = index) {
  let delta = 0;
  for (let j = 0; j < bytes; j++)
    delta += Math.abs(a[index * bytes + j] - b[other * bytes + j]);
  return delta / bytes;
}

// Adapted from artist-reel-engine runRenderEngineContract. The same checks
// must pass regardless of the engine requested. A fallback cannot pass.
function contract(
  p: Project,
  engine: "ffmpeg" | "bloodshot",
  file: (id: string) => string,
  cutaway = false,
) {
  expect(p.run.status, p.run.error).toBe("succeeded");
  expect(p.run.progress).toBe(100);
  expect(p.run.effective, p.run.fallback).toBe(engine);
  expect(p.run.fallback).toBeUndefined();
  expect(p.output?.receipt).toMatchObject({
    requested: engine,
    effective: engine,
    version: expect.any(String),
  });
  expect(p.qa).toMatchObject({
    engine,
    revision: p.revision,
    final: {
      passed: true,
      frames: 180,
      width: 1920,
      height: 1080,
      fps: 30,
      decoded: true,
      hasAudio: true,
    },
  });
  expect(p.output?.receipt?.final).toEqual(p.qa?.final);
  const path = file(p.output!.id);
  const data = readFileSync(path);
  expect(data.length).toBeGreaterThan(10000);
  expect(data.toString("ascii", 4, 8)).toBe("ftyp");
  const movie = decode(path);
  expect(movie.length).toBe(180 * bytes);
  expect(p.qa!.checks.map((c) => c.frame)).toEqual([
    0,
    26,
    52,
    ...(cutaway ? [53, 61, 69, 70, 87, 103, 104, 113, 121] : [53, 87, 121]),
    122,
    151,
    179,
  ]);
  const errors = p.qa!.checks.map((c) =>
    difference(movie, decode(file(c.stillId)), c.frame, 0),
  );
  expect(Math.max(...errors)).toBeLessThan(10);
  return {
    movie,
    audio: decode(path, true),
    maxStillError: Math.max(...errors),
  };
}

test("contrato de motores con orientación, cortes absolutos y mezcla externa", async () => {
  if (process.env.BLOODSHOT_ENABLED === "true") {
    const { checkBloodshot } = await import("../src/server/render/runtime");
    const issue = await checkBloodshot();
    expect(issue, issue).toBeUndefined();
  }
  const env = fixture();
  Object.assign(process.env, env, { RENDER_ENGINE: "ffmpeg" });
  try {
    // Rotated full-range H.264, with asymmetric content and moving marks.
    const dir = join(env.IMPORT_ROOT, "Prueba");
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-y",
      "-display_rotation",
      "90",
      "-i",
      join(dir, "B.mp4"),
      "-an",
      "-c:v",
      "copy",
      "-bsf:v",
      "h264_metadata=video_full_range_flag=1",
      join(dir, "A.mp4"),
    ]);
    const photo = join(dir, "E.png");
    execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=blue:s=320x180,drawbox=x=20:y=20:w=100:h=60:c=yellow:t=fill",
      "-frames:v",
      "1",
      photo,
    ]);
    const { command, get, claim, sources, mediaFile, folder, artifact } =
      await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { folders, music } = sources();
    const { projectId } = command({
      action: "create",
      name: "Comparación",
      targetFrames: 180,
      photos: true,
      folderId: folders[0].id,
      musicId: music[0].id,
      commandId: "create",
    });
    // Start with a catalog, then give both adapters the same non-uniform edit.
    const initial = claim()!;
    await processJob(initial);
    const clips = get(projectId).catalog!.clips;
    const pick = (index: number, inFrame: number, outFrame: number) => ({
      clipId: clips[index].clipId,
      inFrame,
      outFrame,
      keepOriginalAudio: index === 1,
    });
    command({
      action: "save",
      projectId,
      commandId: "irregular",
      expectedRevision: 1,
      draft: {
        acts: [[pick(0, 3, 56)], [pick(1, 19, 88)], [pick(0, 60, 118)]],
      },
    });
    const run = async () => {
      await processJob(claim()!);
      const p = get(projectId);
      expect(readdirSync(folder(p)).some((x) => x.startsWith("tmp-"))).toBe(
        false,
      );
      return p;
    };
    const a = await run();
    const one = contract(a, "ffmpeg", (id) => mediaFile(a, id)!);
    // The rotated 16:9 shot has black side bars. The middle shot fills the frame.
    const left = (frame: number) =>
      one.movie[frame * bytes + 3 * (12 * 64 + 6)];
    expect(left(52)).toBeLessThan(12);
    expect(left(53)).toBeGreaterThan(80);
    expect(left(121)).toBeGreaterThan(80);
    expect(left(122)).toBeLessThan(12);
    // Verify that the reference mix contains the recording.
    // Compare the left channel in each frame across both picture changes.
    const source = decode(join(dir, "B.mp4"), true);
    for (let frame = 69; frame <= 104; frame++) {
      let dot = 0,
        original = 0,
        rendered = 0;
      for (let i = 0; i < 1600; i++) {
        const x = source.readInt16LE(((frame - 53 + 19) * 1600 + i) * 4);
        const y = one.audio.readInt16LE((frame * 1600 + i) * 4);
        dot += x * y;
        original += x * x;
        rendered += y * y;
      }
      expect(dot / Math.sqrt(original * rendered)).toBeGreaterThan(0.9);
    }
    const withPhoto = async (current: "ffmpeg" | "bloodshot") => {
      const cutawayPhotoId = clips.find((x) => x.photo)!.clipId;
      // Simulate a photo never selected by the first assembly.
      rmSync(artifact(a, cutawayPhotoId + ".mov"), { force: true });
      command({
        action: "save",
        projectId,
        commandId: "photo",
        expectedRevision: 2,
        draft: {
          acts: [
            [pick(0, 3, 56)],
            [{ ...pick(1, 19, 88), cutawayPhotoId }],
            [pick(0, 60, 118)],
          ],
        },
      });
      const still = decode(photo);
      const compare = async (engine: "ffmpeg" | "bloodshot") => {
        const result = await run();
        expect(result.edl!.acts[1][0]).toMatchObject({
          cutawayPhotoId,
          ...pick(1, 19, 88),
        });
        const output = contract(
          result,
          engine,
          (id) => mediaFile(result, id)!,
          true,
        );
        expect(output.audio.equals(one.audio)).toBe(true);
        // The whole 69-frame recording still plays. Only frames 70–103 change.
        for (let i = 0; i < 180; i++) {
          const error =
            i >= 70 && i < 104
              ? difference(output.movie, still, i, 0)
              : difference(output.movie, one.movie, i);
          expect(error, engine + " frame " + i).toBeLessThan(8);
        }
      };
      await compare(current);
      if (current === "bloodshot") {
        command({
          action: "render",
          projectId,
          commandId: "ff-photo",
          expectedRevision: 3,
          engine: "ffmpeg",
        });
        await compare("ffmpeg");
      }
    };
    if (process.env.BLOODSHOT_ENABLED !== "true") {
      await withPhoto("ffmpeg");
      return;
    }
    const rerender = (id: string) =>
      command({
        action: "render",
        projectId,
        commandId: id,
        expectedRevision: 2,
        engine: "bloodshot",
      });
    rerender("bs");
    const b = await run();
    const two = contract(b, "bloodshot", (id) => mediaFile(b, id)!);
    expect(b.edl).toEqual(a.edl);
    expect(b.output?.receipt?.version).toBe("0.1.1");
    expect(b.output?.receipt?.backend).toBeTruthy();
    expect(b.output?.receipt?.mixId).toBe(a.output?.receipt?.mixId);
    expect(b.qa?.final?.lufs).toBeCloseTo(a.qa!.final!.lufs!, 1);
    expect(one.audio.equals(two.audio)).toBe(true);
    const maxError = Math.max(
      ...Array.from({ length: 180 }, (_, i) =>
        difference(one.movie, two.movie, i),
      ),
    );
    expect(maxError).toBeLessThan(8);
    console.info({
      maxError,
      ffmpegStill: one.maxStillError,
      bloodshotStill: two.maxStillError,
      backend: b.run.backend,
      lufs: b.qa?.final?.lufs,
      peak: b.qa?.final?.peakDbtp,
    });
    rerender("repeat");
    const repeated = await run();
    expect(repeated.run.effective).toBe("bloodshot");
    expect(repeated.output?.receipt).toMatchObject({
      reuse: true,
      stillHits: 9,
      stillCount: 9,
    });
    expect(repeated.output?.id).toBe(b.output?.id);
    expect(repeated.output?.receipt?.version).toBe(b.output?.receipt?.version);
    expect(repeated.qa?.checks).toEqual(b.qa?.checks);
    await withPhoto("bloodshot");
  } finally {
    rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
  }
}, 300000);
