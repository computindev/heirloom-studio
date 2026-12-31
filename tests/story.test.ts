import { test, expect } from "vitest";
import { join, dirname } from "node:path";
import { copyFileSync, rmSync } from "node:fs";
import { fixture } from "./fixtures";
test("montaje local con fotografía, escena pendiente y versión anterior", async () => {
  const env = fixture();
  Object.assign(process.env, env, { RENDER_ENGINE: "ffmpeg" });
  try {
    copyFileSync(
      "public/demo/1476514525535-07fb3b4ae5f1.jpg",
      join(env.IMPORT_ROOT, "Prueba", "foto.jpg"),
    );
    const { get, command, claim, sources } =
      await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { folders, music } = sources();
    const { projectId } = command({
      action: "create",
      commandId: "new",
      name: "Mi viaje",
      photos: true,
      style: "lively",
      targetFrames: 180,
      folderId: folders[0].id,
      musicId: music[0].id,
    });
    await processJob(claim(projectId)!);
    const p = get(projectId);
    expect(p.run.status, p.run.error).toBe("succeeded");
    expect(
      p.catalog!.clips.find((x) => x.photo),
      p.excluded.join(","),
    ).toMatchObject({ frames: 120, hasAudio: false });
    expect(p.edl!.acts.flat()).toHaveLength(3);
    expect(p.usage).toEqual([]);
    const base = { expectedRevision: 1, projectId };
    command({
      ...base,
      action: "scene",
      commandId: "idea",
      cutId: "0-0",
      instruction: "Otra toma con más movimiento",
    });
    const next = get(projectId);
    expect(next.edl).toEqual(p.edl);
    expect(next.proposal!.acts.slice(1)).toEqual(p.edl!.acts.slice(1));
    expect(next.proposal!.acts[0]).not.toEqual(p.edl!.acts[0]);
    command({ ...base, action: "accept", commandId: "approve" });
    await processJob(claim(projectId)!);
    const revised = get(projectId);
    expect(revised.output?.revision, revised.run.error).toEqual(2);
    expect(revised.output?.frames).toBe(180);
    const { clean } = await import("../src/arrange");
    const finish = {
      title: "Día 1 · 100% de sol",
      credit: "Ana's film",
      color: "sun",
      dissolve: true,
    };
    command({
      projectId,
      expectedRevision: 2,
      commandId: "finish",
      action: "save",
      draft: { acts: clean(revised.edl!) },
      finish,
    });
    await processJob(claim(projectId)!);
    const finished = get(projectId);
    expect(finished.run.status, finished.run.error).toBe("succeeded");
    expect(finished.finish).toEqual(finish);
    expect(finished.output?.frames).toBe(180);
    expect(finished.output?.receipt?.final.sha256).not.toBe(
      revised.output?.receipt?.final.sha256,
    );
    if (process.env.BLOODSHOT_ENABLED === "true") {
      command({
        projectId,
        expectedRevision: 3,
        commandId: "second",
        action: "render",
        engine: "bloodshot",
      });
      await processJob(claim(projectId)!);
      const second = get(projectId);
      expect(second.run.status, second.run.error).toBe("succeeded");
      expect(second.output?.receipt?.effective).toBe("bloodshot");
      expect(second.output?.frames).toBe(180);
    }
  } finally {
    rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
  }
}, 180000);
