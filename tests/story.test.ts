import { test, expect } from "vitest";
import { join, dirname } from "node:path";
import { appendFileSync, copyFileSync, rmSync, existsSync } from "node:fs";
import { fixture } from "./fixtures";
test("montaje local con fotografía, escena pendiente y versión anterior", async () => {
  const env = fixture();
  Object.assign(process.env, env, { RENDER_ENGINE: "ffmpeg" });
  try {
    copyFileSync(
      "public/demo/1476514525535-07fb3b4ae5f1.jpg",
      join(env.IMPORT_ROOT, "Prueba", "foto.jpg"),
    );
    for (const file of [
      "1470770841072-f978cf4d019e.jpg",
      "1470071459604-3b5ec3a7fe05.jpg",
    ]) {
      copyFileSync(
        join("public/demo", file),
        join(env.IMPORT_ROOT, "Prueba", file),
      );
    }
    const { get, command, claim, sources, artifact, mediaFile } =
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
    expect(p.edl!.acts.flat()).toHaveLength(4);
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
    command({
      ...base,
      action: "accept",
      commandId: "approve",
      proposalId: next.proposalId,
    });
    await processJob(claim(projectId)!);
    const revised = get(projectId);
    expect(revised.output?.revision, revised.run.error).toEqual(2);
    expect(revised.output?.frames).toBe(180);
    const { clean } = await import("../src/arrange");
    const draft = clean(revised.edl!);
    const spare = revised.catalog!.clips.find(
      (c) => c.photo && !draft.flat().some((x) => x.clipId === c.clipId),
    )!;
    expect(existsSync(artifact(revised, spare.clipId + ".mov"))).toBe(false);
    expect(existsSync(artifact(revised, spare.clipId + "-still.mkv"))).toBe(
      true,
    );
    expect(mediaFile(revised, spare.proxyId)).toBe(
      artifact(revised, spare.proxyId),
    );
    expect(mediaFile(revised, spare.keyframeIds[0])).toBeTruthy();
    const { probe } = await import("../src/server/media/process");
    expect((await probe(artifact(revised, spare.proxyId))).seconds).toBe(4);
    // Only remove our temporary fixture copy. An unused photo must remain
    // editable offline even if the library is no longer mounted.
    rmSync(join(env.IMPORT_ROOT, "Prueba", spare.description));
    draft[0][0] = {
      ...draft[0][0],
      clipId: spare.clipId,
      keepOriginalAudio: false,
    };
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
      draft: { acts: draft },
      finish,
    });
    await processJob(claim(projectId)!);
    const finished = get(projectId);
    expect(finished.run.status, finished.run.error).toBe("succeeded");
    expect(existsSync(artifact(finished, spare.clipId + ".mov"))).toBe(true);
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
    const { verifiedFilm } = await import("../src/server/functions/tv.server");
    const film = get(projectId).output!;
    const selection = {
      projectId,
      revision: film.revision,
      artifactId: film.id,
      seconds: 1.2,
    };
    const path = await verifiedFilm(selection);
    expect(path).toBe(artifact(finished, film.id));
    for (const changed of [
      { revision: 1 },
      { artifactId: spare.proxyId },
      { seconds: -1 },
      { seconds: 9 },
    ]) {
      await expect(
        verifiedFilm({ ...selection, ...changed }),
      ).rejects.toThrow();
    }
    appendFileSync(path, "changed in test fixture");
    await expect(verifiedFilm(selection)).rejects.toThrow(/exportación/);
  } finally {
    rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
  }
}, 180000);
