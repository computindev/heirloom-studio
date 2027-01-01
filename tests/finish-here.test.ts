import { expect, onTestFinished, test, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { fixture } from "./fixtures";
import { canFinishHere } from "../src/assembly";
import { findMemories } from "../src/server/editorial/finder";
import { captionsFor } from "../src/captions";
import { sha256 } from "../src/server/archive/files";
import { hash } from "../src/server/editorial/bounds";
import { canUseOriginalAudio } from "../src/dialogue";
import type { Project } from "../src/schemas/commands";

const permissions = {
  write: true,
  labels: true,
  transcripts: true,
  allowExternal: true,
};
const words = "Luciérnagas de prueba";
const span = { inFrame: 4, outFrame: 22 };
const key = "only-for-this-local-test";
const request = () =>
  new Request("http://localhost/chat", {
    method: "POST",
    headers: { origin: "http://localhost" },
  });

test("un análisis parcial se termina en local aunque vuelvan las claves", async () => {
  const env = fixture();
  const inputs = env.IMPORT_ROOT;
  const work = env.WORKSPACE_ROOT;
  const temp = dirname(work);
  onTestFinished(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(temp, { recursive: true, force: true });
  });
  const album = join(inputs, "Prueba");
  const original = join(album, "B.mp4");
  const multitrack = join(album, "B-con-dos-pistas.mp4");
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-i",
    original,
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=900:d=4",
    "-map",
    "0:v",
    "-map",
    "0:a",
    "-map",
    "1:a",
    "-c:v",
    "copy",
    "-c:a",
    "aac",
    "-disposition:a:0",
    "0",
    "-disposition:a:1",
    "default",
    multitrack,
  ]);
  renameSync(multitrack, original);
  const originalHash = await sha256(original);
  for (const [name, value] of Object.entries({
    ...env,
    HS_TEST_ENV: "1",
    MEDIA_CONCURRENCY: "1",
    GOOGLE_GENERATIVE_AI_API_KEY: key,
    GEMINI_API_KEY: "",
    VISION_MODEL: "mock",
    TRANSCRIPTION_MODEL: "mock",
    PRICES_PER_MILLION: '{"mock":{"input":1,"output":2}}',
  }))
    vi.stubEnv(name, value);
  // Keep the SDK, indexing, validation, FFmpeg and VAD. The second picture
  // fails *after* its successful audio response, leaving words on that clip.
  const transport = vi.fn(async (_url: unknown, init: RequestInit) => {
    const prompt: string = JSON.parse(String(init.body)).contents[0].parts[0]
      .text;
    const value = prompt.startsWith("Transcribe")
      ? { voice: [span], laughter: [], transcript: [{ ...span, text: words }] }
      : {
          description: prompt.includes(words) ? "" : "Colores de prueba",
          emotionScore: 0.6,
          visualQuality: 0.8,
        };
    return Response.json({
      candidates: [
        {
          content: { role: "model", parts: [{ text: JSON.stringify(value) }] },
          finishReason: "STOP",
        },
      ],
      usageMetadata: {
        promptTokenCount: 4,
        candidatesTokenCount: 3,
        totalTokenCount: 7,
      },
    });
  });
  vi.stubGlobal("fetch", transport);
  const db = await import("../src/server/jobs/db");
  const { processJob } = await import("../src/server/effect/pipeline/run");
  const { invoke } = await import("../src/server/agent/headless");
  writeFileSync(join(album, db.pickerMarker), "");
  const { folders, music } = db.sources();
  const { projectId } = db.command({
    action: "create",
    commandId: "start",
    mode: "automatic",
    consent: true,
    limitedUse: true,
    folderId: folders[0].id,
    musicId: music[0].id,
    protectVoices: true,
    interpretDialogue: true,
    name: "El verano",
    targetFrames: 90,
  });
  const current = () => db.get(projectId);
  const stale = db.claim(projectId)!;
  // Resume a catalog refresh that pinned the older non-default recording.
  stale.refreshAudio = {
    [originalHash]: { clipId: hash([originalHash, "norm-v1"]), audioStream: 1 },
  };
  expect(db.update(stale)).toBe(true);
  const originalClaim = structuredClone(stale);
  await processJob(stale);
  const failed = current();
  expect(failed.run.status).toBe("failed");
  expect(canFinishHere(failed)).toBe(true);
  const voice = failed.catalog!.clips.find((c) => c.hasAudio)!;
  expect(failed.evidence?.[voice.clipId]?.audioStream).toBe(1);
  expect(Object.keys(failed.indexErrors!)).toEqual([voice.clipId]);
  expect(voice.transcript?.[0].text).toBe(words);
  expect(failed.usage?.map((u) => u.cost)).toEqual([0.00001, 0.00001, 0.00001]);
  expect(transport).toHaveBeenCalledTimes(3);
  transport.mockClear();
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "");
  const base = { projectId, expectedRevision: failed.revision };
  const order = {
    ...base,
    action: "finishHere",
    runId: failed.run.id,
    commandId: "choose",
  };
  expect(() => db.command({ ...order, expectedRevision: 0 })).toThrow(
    /edición cambió/,
  );
  expect(() => db.command({ ...order, runId: "stale" })).toThrow(
    /trabajo cambió/,
  );
  expect(() =>
    db.command({ ...base, action: "localAssembly", commandId: "early" }),
  ).toThrow(/análisis completo/);
  expect(() => db.agentCommand(order)).toThrow();
  expect(
    await invoke("command", { command: order }, permissions),
  ).toMatchObject({ ok: false });
  expect(await invoke("project", { projectId }, permissions)).toMatchObject({
    canFinishHereInStudio: true,
    canAssembleLocally: false,
    pendingAnalysis: 1,
  });
  expect(current()).toEqual(failed);
  expect(canFinishHere({ ...failed, catalog: undefined })).toBe(false);
  expect(
    canFinishHere({ ...failed, run: { ...failed.run, status: "cancelled" } }),
  ).toBe(false);
  expect(canFinishHere({ ...failed, indexErrors: {} })).toBe(true);
  renameSync(inputs, join(temp, "disconnected"));
  const receipt = db.command(order);
  expect(db.command(order)).toEqual(receipt);
  const queued = current();
  expect(queued).toMatchObject({
    mode: "manual",
    localOnly: true,
    consent: false,
    limitedUse: false,
    fromGooglePhotos: true,
    usage: failed.usage,
    interpretDialogue: false,
    run: { operation: "finishHere", status: "queued" },
  });
  expect(queued.familyLocal).toBeUndefined();
  expect(JSON.stringify(queued)).not.toMatch(/Luciérnagas|Colores de prueba/);
  expect(queued.catalog?.clips.map((c) => c.sourceHash)).toEqual(
    failed.catalog!.clips.map((c) => c.sourceHash),
  );
  expect(queued.catalog?.clips.find((c) => c.hasAudio)?.reservedVoice).toEqual([
    span,
  ]);
  expect(db.update(originalClaim, "succeeded")).toBe(false);
  expect(db.canSendAi(originalClaim)).toBe(false);
  expect(
    db.canSendAi({
      ...originalClaim,
      run: { ...originalClaim.run, attempt: undefined },
    }),
  ).toBe(false);

  // Cancelling the queued work and reopening the library must not resurrect
  // the old job or its credentials. Keep a late response during the new run.
  db.command({
    ...base,
    action: "cancel",
    runId: receipt.runId,
    commandId: "cancel",
  });
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", key);
  vi.stubEnv("HEIRLOOM_AGENT_GEMINI_API_KEY", key);
  vi.stubEnv("HEIRLOOM_AGENT_OPENAI_API_KEY", "sk-" + key);
  db.restore();
  const local = { ...permissions, allowExternal: false };
  const send = (command: object) =>
    invoke("command", { command: { ...base, ...command } }, local);
  expect(
    await send({ action: "retry", commandId: "resume", runId: receipt.runId }),
  ).toMatchObject({ ok: true });
  const active = db.claim(projectId)!;
  const late = {
    stage: "vision" as const,
    model: "mock",
    input: 1,
    output: 0,
    cost: 0.000001,
  };
  db.recordAiUsage(originalClaim, late);
  expect(db.canSendAi(active)).toBe(false);
  const outdated = {
    ...active,
    mode: "automatic" as const,
    localOnly: undefined,
    consent: true,
  };
  expect(db.canSendAi(outdated)).toBe(false);
  expect(db.update(outdated)).toBe(false);
  await processJob(active);
  const movie = current();
  expect(movie.run.status, movie.run.error).toBe("succeeded");
  expect(movie.output?.receipt?.final).toMatchObject({
    frames: 90,
    passed: true,
    decoded: true,
    hasAudio: true,
  });
  expect(movie.usage).toEqual([...failed.usage!, late]);
  expect(movie.evidence?.[voice.clipId]).toMatchObject({
    provider: "local",
    audioModel: "Silero VAD v6 · local",
  });
  expect(movie.evidence?.[voice.clipId]?.visionModel).toBeUndefined();
  expect(captionsFor(movie)).toEqual([]);
  expect(
    findMemories([movie], { query: "Luciérnagas", includeYearNotes: false })
      .matches,
  ).toEqual([]);
  const { askStudio } = await import("../src/server/agent/turn.server");
  const turn = (p: Project, provider: "gemini" | "openai" | "local") =>
    askStudio(request(), {
      projectId: p.id,
      expectedRevision: p.revision,
      expectedCatalogHash: p.edl!.catalogHash,
      message: "Título Verano",
      context: [],
      shot: 1,
      provider,
      remote: provider !== "local",
      useAnalysisKey: provider === "gemini",
    });
  expect(await turn(movie, "gemini")).toMatchObject({
    error: true,
    answer: expect.stringMatching(/solo funciona en local/),
  });
  expect(await turn(movie, "openai")).toMatchObject({ error: true });
  const { candidate: title } = await turn(movie, "local");
  expect(title?.finish).toMatchObject({ title: "Verano", lowerTitle: true });
  expect(
    await send({ action: "retryClip", commandId: "old", clipId: voice.clipId }),
  ).toMatchObject({ ok: false });
  expect(await send({ action: "direct", commandId: "another" })).toMatchObject({
    ok: true,
  });
  await processJob(db.claim(projectId)!);
  expect(current().output).toEqual(movie.output);
  expect(current().edl).toEqual(movie.edl);
  const reviewed = current();
  expect(() =>
    db.command({ ...order, commandId: "replace", runId: reviewed.run.id }),
  ).toThrow();
  expect(current()).toEqual(reviewed);
  if (reviewed.proposal)
    db.command({
      ...base,
      commandId: "keep",
      action: "discard",
      proposalId: reviewed.proposalId,
    });
  db.command({
    ...base,
    action: "propose",
    commandId: "review-title",
    expectedCatalogHash: movie.edl!.catalogHash,
    draft: { acts: title!.acts },
    finish: title!.finish,
  });
  db.command({
    ...base,
    action: "accept",
    commandId: "accept-title",
    proposalId: current().proposalId,
  });
  await processJob(db.claim(projectId)!);
  const titled = current();
  expect(titled.output?.revision).toBe(2);
  expect(titled.finish).toMatchObject({ title: "Verano", lowerTitle: true });
  const issue = (fields: object) =>
    db.command({
      projectId,
      expectedRevision: current().revision,
      ...fields,
    });
  renameSync(join(temp, "disconnected"), inputs);
  issue({ action: "index", commandId: "refresh" });
  await processJob(db.claim(projectId)!);
  expect(current().run.status).toBe("succeeded");
  expect(current().edl?.catalogHash).toBe(titled.edl?.catalogHash);
  expect(db.editVersions(projectId, current().revision)).toEqual(
    expect.arrayContaining([expect.objectContaining({ revision: 1 })]),
  );
  issue({ action: "restoreVersion", commandId: "undo-title", revision: 1 });
  issue({
    action: "accept",
    commandId: "accept-undo",
    proposalId: current().proposalId,
  });
  await processJob(db.claim(projectId)!);
  expect(current().output?.revision).toBe(3);
  expect(current().finish?.title).toBeFalsy();
  expect(
    current().catalog?.clips.find((c) => c.hasAudio)?.reservedVoice,
  ).toEqual([span]);
  const { exportProject } = await import("../src/server/archive/export");
  const { duplicateProject } = await import("../src/server/archive/restore");
  const dir = join(temp, "copy");
  await exportProject(projectId, dir, {
    work,
    inputs,
    transcripts: true,
    originals: true,
  });
  const path = join(dir, "project.json");
  expect(readFileSync(path, "utf8")).not.toMatch(
    /Luciérnagas|Colores de prueba/,
  );
  const restored = db.get(await duplicateProject(dir, await sha256(path)));
  expect(restored).toMatchObject({
    mode: "manual",
    localOnly: true,
    fromGooglePhotos: true,
    consent: false,
  });
  expect(await turn(restored, "openai")).toMatchObject({ error: true });
  db.command({
    projectId: restored.id,
    expectedRevision: restored.revision,
    commandId: "restored-ingest",
    action: "ingest",
  });
  await processJob(db.claim(restored.id)!);
  const restoredMovie = db.get(restored.id);
  expect(restoredMovie.run.status, restoredMovie.run.error).toBe("succeeded");
  expect(restoredMovie.localOnly).toBe(true);
  const restoredClip = restoredMovie.catalog?.clips.find(
    (c) => c.sourceHash === originalHash,
  );
  expect(restoredClip).toMatchObject({
    clipId: voice.clipId,
    reservedVoice: [span],
  });
  expect(canUseOriginalAudio(restoredClip, span)).toBe(false);
  expect(await turn(restoredMovie, "gemini")).toMatchObject({ error: true });

  const reimport = issue({ action: "ingest", commandId: "reimport" });
  expect(db.claim(projectId)).toBeDefined();
  issue({
    action: "cancel",
    commandId: "cancel-reimport",
    runId: reimport.runId,
  });
  db.restore();
  issue({
    action: "retry",
    commandId: "retry-reimport",
    runId: reimport.runId,
  });
  await processJob(db.claim(projectId)!);
  const reimported = current();
  expect(reimported.run.status, reimported.run.error).toBe("succeeded");
  expect(reimported).toMatchObject({
    mode: "manual",
    localOnly: true,
    consent: false,
    limitedUse: false,
  });
  const reimportedClip = reimported.catalog?.clips.find(
    (c) => c.sourceHash === originalHash,
  );
  expect(reimportedClip).toMatchObject({
    clipId: voice.clipId,
    reservedVoice: [span],
    transcript: null,
  });
  expect(reimported.evidence?.[voice.clipId]?.audioStream).toBe(1);
  expect(canUseOriginalAudio(reimportedClip, span)).toBe(false);
  expect(await sha256(original)).toBe(originalHash);
  expect(transport).not.toHaveBeenCalled();
}, 240000);
