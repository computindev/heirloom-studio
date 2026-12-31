import { test, expect, vi } from "vitest";
import { fixture } from "./fixtures";
import { dirname } from "node:path";
import { rmSync } from "node:fs";
import {
  exampleAudio,
  exampleVision,
} from "../src/server/effect/services/fixtures";

test("Gemini con transporte grabado recupera solo el clip pendiente y descarta un Draft inválido", async () => {
  const env = fixture();
  vi.stubEnv("WORKSPACE_ROOT", env.WORKSPACE_ROOT);
  vi.stubEnv("IMPORT_ROOT", env.IMPORT_ROOT);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "local");
  vi.stubEnv("VISION_MODEL", "sample");
  vi.stubEnv("TRANSCRIPTION_MODEL", "sample");
  vi.stubEnv("DIRECTOR_MODEL", "sample");
  vi.stubEnv(
    "PRICES_PER_MILLION",
    JSON.stringify({ sample: { input: 1, output: 2 } }),
  );
  const calls = { vision: 0, audio: 0, director: 0 };
  const transport = vi.fn(async (_url: unknown, init: RequestInit) => {
    const prompt = JSON.parse(String(init.body)).contents[0].parts[0]
      .text as string;
    let answer;
    if (prompt.startsWith("Describe")) {
      calls.vision++;
      answer = exampleVision;
    } else if (prompt.startsWith("Transcribe")) {
      calls.audio++;
      answer =
        calls.audio === 1
          ? { ...exampleAudio, voice: [{ inFrame: 10, outFrame: 9999 }] }
          : exampleAudio;
    } else {
      calls.director++;
      const clips = JSON.parse(prompt.slice(prompt.indexOf('{"catalog"')))
        .catalog.clips;
      const [opening, middle, closing] = [0, 1, 0].map((index, i) => [
        {
          clipId: calls.director === 1 ? "inventado" : clips[index].clipId,
          inFrame: i === 2 ? 60 : 0,
          outFrame: i === 2 ? 120 : 60,
          keepOriginalAudio: index === 1,
        },
      ]);
      answer = { opening, middle, closing };
    }
    return Response.json({
      candidates: [
        {
          content: { role: "model", parts: [{ text: JSON.stringify(answer) }] },
          finishReason: "STOP",
        },
      ],
      usageMetadata: {
        promptTokenCount: 2,
        candidatesTokenCount: 3,
        totalTokenCount: 5,
      },
    });
  });
  vi.stubGlobal("fetch", transport);
  try {
    const { claim, command, sources, get } =
      await import("../src/server/jobs/db");
    const { processJob } = await import("../src/server/effect/pipeline/run");
    const { folders, music } = sources();
    const { projectId } = command({
      action: "create",
      commandId: "one",
      mode: "automatic",
      consent: true,
      folderId: folders[0].id,
      musicId: music[0].id,
      name: "Prueba",
      targetFrames: 180,
    });
    const run = async () => {
      await processJob(claim()!);
      return get(projectId);
    };
    const p = await run();
    expect(p.run.status).toBe("failed");
    expect(p.catalog?.clips).toHaveLength(2);
    expect(p.catalog?.clips[0].description).toBe(exampleVision.description);
    expect(Object.keys(p.indexErrors!)).toEqual([p.catalog?.clips[1].clipId]);
    expect(calls).toEqual({ audio: 1, vision: 1, director: 0 });
    const base = { projectId, expectedRevision: 1 };
    expect(() =>
      command({ ...base, commandId: "too-early", action: "localAssembly" }),
    ).toThrow(/análisis completo/);
    expect(() =>
      command({
        ...base,
        commandId: "bad",
        action: "retryClip",
        clipId: p.catalog!.clips[0].clipId,
      }),
    ).toThrow();
    command({
      ...base,
      commandId: "two",
      action: "retryClip",
      clipId: p.catalog!.clips[1].clipId,
    });
    const second = await run();
    expect(second.indexErrors).toEqual({});
    expect(second.catalog?.clips[1].voice).toEqual(exampleAudio.voice);
    expect(second.run.status).toBe("failed");
    expect(second.run.error).toMatch(/Montaje.*estructura/);
    expect(second.run.error).not.toMatch(/inventado|Revisa el modelo/);
    expect(second.edl).toBeUndefined();
    expect(calls).toEqual({ audio: 2, vision: 2, director: 1 });
    command({
      ...base,
      commandId: "three",
      action: "retry",
      runId: get(projectId).run.id,
    });
    expect(get(projectId).run.operation).toBeUndefined();
    command({
      ...base,
      commandId: "stop",
      action: "cancel",
      runId: get(projectId).run.id,
    });
    command({ ...base, commandId: "local", action: "localAssembly" });
    command({
      ...base,
      commandId: "stop-local",
      action: "cancel",
      runId: get(projectId).run.id,
    });
    command({ ...base, commandId: "first", action: "direct" });
    const visual = await import("../src/server/media/visual");
    const assess = vi
      .spyOn(visual, "assess")
      .mockRejectedValueOnce(new Error("Interrupción del control de imagen"));
    const interrupted = await run();
    assess.mockRestore();
    expect(interrupted.run.status).toBe("failed");
    expect(interrupted.edl?.revision).toBe(1);
    expect(interrupted.output).toBeUndefined();
    expect(calls.director).toBe(2);
    command({
      ...base,
      commandId: "resume",
      action: "retry",
      runId: get(projectId).run.id,
    });
    const third = await run();
    expect(third.run.status, third.run.error).toBe("succeeded");
    expect(third.output?.revision).toBe(1);
    expect(third.proposal).toBeUndefined();
    expect(third.qa?.final?.passed).toBe(true);
    expect(calls).toEqual({ audio: 2, vision: 2, director: 2 });
    expect(() =>
      command({ ...base, commandId: "already", action: "localAssembly" }),
    ).toThrow();
    expect(third.usage).toHaveLength(6);
    expect(third.usage?.every((x) => x.cost === 8 / 1e6)).toBe(true);
    command({ ...base, commandId: "four", action: "index" });
    const refreshed = await run();
    expect(refreshed.catalog).toEqual(third.catalog);
    expect(transport).toHaveBeenCalledTimes(6);
  } finally {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    rmSync(dirname(env.WORKSPACE_ROOT), { recursive: true, force: true });
  }
});
