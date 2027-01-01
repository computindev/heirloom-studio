import { test, expect } from "vitest";
import { join } from "node:path";
import { mkdirSync, renameSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { fieldMix, windOption } from "../src/wind";
import { hash } from "../src/server/editorial/bounds";

// A completed catalog is a recovery boundary. Start too long, resume from
// that catalog, approve the microphone, change its level, then recover it.
test("a shorter first cut and a return to the original still have a matched audition", async () => {
  const dir = join(process.env.IMPORT_ROOT!, "Sendero");
  mkdirSync(dir, { recursive: true });
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=320x180:r=30:d=7.2",
    "-f",
    "lavfi",
    "-i",
    "anoisesrc=amplitude=0.031:sample_rate=48000:seed=392:duration=7.2",
    "-threads",
    "1",
    join(dir, "Uno.mp4"),
  ]);
  const { command, claim, get, sources, artifact } =
    await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { projectId } = command({
    action: "create",
    name: "A lo lejos",
    commandId: "first",
    folderId: sources().folders[0].id,
    musicId: "walzer-memory",
    targetFrames: 240,
    protectVoices: true,
    discover: true,
  });
  const run = async () => {
    await processJob(claim(projectId)!);
    return get(projectId);
  };
  const short = await run();
  expect(short.run.status).toBe("failed");
  expect(short.catalog?.clips).toHaveLength(1);
  command({
    action: "shorterTarget",
    commandId: "fit",
    projectId,
    expectedRevision: 1,
    targetFrames: 180,
  });
  const pick = await run();
  expect(pick.run.status, pick.run.error).toBe("succeeded");
  const offered = pick.stories!.find((s) => s.kind === "ambience")!;
  expect(offered).toBeDefined();
  expect(windOption(pick, offered)).toBe(true);
  command({
    action: "chooseStory",
    projectId,
    expectedRevision: 2,
    commandId: "hear",
    storyId: offered.id,
    runId: pick.run.id,
  });
  const original = await run();
  expect(original.run.status, original.run.error).toBe("succeeded");
  expect(original.finish).toBeUndefined();
  const { clean } = await import("../src/arrange");
  command({
    action: "save",
    projectId,
    expectedRevision: original.revision,
    commandId: "lower",
    draft: { acts: clean(original.edl!) },
    finish: {
      color: "natural",
      dissolve: false,
      title: "",
      credit: "",
      sourceReduction: 6,
    },
  });
  const current = await run();
  expect(current.run.status, current.run.error).toBe("succeeded");
  expect(fieldMix(current)).toBeUndefined();
  const base = { projectId, expectedRevision: current.revision };
  command({
    ...base,
    action: "restoreVersion",
    revision: original.revision,
    commandId: "restore",
  });
  const review = get(projectId);
  expect(review.proposalFinish).toBeUndefined();
  expect(fieldMix(review)?.edl).toEqual(review.proposal);
  const clip = review.catalog!.clips[0];
  const { listenMoment } = await import("../src/server/functions/media.server");
  async function listen(run: string, wind: number) {
    const url =
      "/api/media/" +
      projectId +
      "/" +
      clip.proxyId +
      "?moment=" +
      clip.clipId +
      "&from=0&to=180&recording=" +
      run +
      "&wind=" +
      wind;
    return listenMoment(
      new Request("http://127.0.0.1:3000" + url, {
        headers: { "X-Heirloom-Selection": hash([url, hash(clip)]) },
      }),
      projectId,
      clip.proxyId,
    );
  }
  const response = await listen(review.run.id, 0);
  expect(response.status).toBe(200);
  await response.arrayBuffer();
  command({
    ...base,
    action: "discard",
    commandId: "keep",
    proposalId: review.proposalId,
  });
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=s=320x180:d=3",
    "-threads",
    "1",
    join(dir, "Dos.mp4"),
  ]);
  const save = (expectedRevision: number, reduced: boolean) =>
    command({
      projectId,
      expectedRevision,
      action: "save",
      commandId: "filter-" + reduced,
      draft: { acts: clean(original.edl!) },
      finish: {
        color: "natural",
        dissolve: false,
        title: "",
        credit: "",
        ...(reduced && { reduceWind: true }),
      },
    });
  save(current.revision, true);
  const approved = await run();
  expect(approved.run.status, approved.run.error).toBe("succeeded");
  // Both sound choices depend on the auditioned microphone. Swapping a
  // perfectly valid recording must block a cache hit and a new audition.
  async function replaceThenRecover(p: typeof approved, reduce: boolean) {
    const wav = artifact(p, clip.clipId + ".wav");
    const replay = (step: string) =>
      command({
        projectId,
        expectedRevision: p.revision,
        commandId: step + "-" + reduce,
        action: "render",
      });
    renameSync(wav, wav + ".old");
    try {
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "sine=f=187:d=7.2:r=48000",
        "-ac",
        "2",
        wav,
      ]);
      const response = await listen(p.run.id, Number(reduce));
      expect(response.ok).toBe(false);
      replay("swap");
      const fail = await run();
      expect(fail.run.status).toBe("failed");
      expect(fail.run.error).toContain("huella");
      expect(fail.output).toEqual(p.output);
    } finally {
      renameSync(wav + ".old", wav);
    }
    replay("recover");
    const verified = await run();
    expect(verified.run.status, verified.run.error).toBe("succeeded");
    expect(verified.output?.id).toBe(p.output!.id);
    expect(verified.run.reuse).toBe(true);
    return verified;
  }
  const again = await replaceThenRecover(approved, true);
  command({
    projectId,
    expectedRevision: again.revision,
    action: "index",
    commandId: "incompatible",
  });
  const veto = await run();
  expect(veto.run.status).toBe("failed");
  expect(veto.run.error).toMatch(/Reducir viento/);
  expect(veto.catalog).toEqual(approved.catalog);
  expect(veto.output).toEqual(approved.output);
  expect((await listen(approved.run.id, 1)).status).toBe(404);
  const replay = await listen(veto.run.id, 1);
  expect(replay.status).toBe(200);
  await replay.arrayBuffer();
  save(approved.revision, false);
  const plain = await run();
  expect(plain.run.status, plain.run.error).toBe("succeeded");
  await replaceThenRecover(plain, false);
  command({
    projectId,
    expectedRevision: plain.revision,
    action: "index",
    commandId: "refresh",
  });
  const expanded = await run();
  expect(expanded.run.status, expanded.run.error).toBe("succeeded");
  expect(expanded.catalog!.clips).toHaveLength(2);
  expect(expanded.fieldRecording).toBeUndefined();
  // An older snapshot may already contain an obsolete single-clip receipt.
  const { captureRevision } = await import("../src/server/archive/format");
  expect(
    captureRevision(
      { ...expanded, fieldRecording: original.fieldRecording },
      new Set(),
    ).fieldRecording,
  ).toBeUndefined();

  command({
    projectId,
    expectedRevision: expanded.revision,
    action: "save",
    commandId: "more",
    draft: { acts: clean(expanded.edl!) },
    finish: { ...expanded.finish, credit: "Dos tomas" },
  });
  const last = await run();
  expect(last.run.status, last.run.error).toBe("succeeded");
  const { exportProject } = await import("../src/server/archive/export");
  const { verifyProject } = await import("../src/server/archive/restore");
  const dest = join(process.env.HEIRLOOM_BACKUP_ROOT!, "copia");
  const work = process.env.WORKSPACE_ROOT!,
    inputs = process.env.IMPORT_ROOT!;
  const backup = await exportProject(projectId, dest, {
    work,
    inputs,
    transcripts: false,
    originals: false,
  });
  expect(backup.revisions).toBeGreaterThan(1);
  expect(await verifyProject(dest)).toMatchObject({
    revisions: backup.revisions,
  });
  execFileSync(process.execPath, [
    "--import",
    "tsx",
    "scripts/archive.ts",
    "restore",
    dest,
    dest + "-otra",
  ]);
});
