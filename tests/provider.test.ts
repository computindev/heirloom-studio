import { test, expect, vi } from "vitest";
import { Effect, Schema as S } from "effect";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { AiService } from "../src/server/effect/services";
import { Catalog } from "../src/schemas/contracts";
import type { Project } from "../src/schemas/commands";
test("SDK de Gemini con transporte local: autorización, 429, contrato, privacidad y caché", async () => {
  const dir = mkdtempSync(join(tmpdir(), "hs-sdk-"));
  vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
  vi.stubEnv("IMPORT_ROOT", join(dir, "imports"));
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "fixture");
  const project: Project = {
    mode: "automatic",
    interpretDialogue: true,
    protectVoices: true,
    consent: false,
    id: "p",
    name: "test",
    folderId: "d",
    musicId: "m",
    targetFrames: 90,
    revision: 1,
    updated: 0,
    excluded: [],
    usage: [],
    run: { id: "r", status: "running", stage: "index", progress: 0 },
  };
  const path = join(dir, "work", "p", "artifacts");
  mkdirSync(path, { recursive: true });
  const asset = {
    clipId: "a".repeat(64),
    keyframeIds: ["k1", "k2", "k3"],
    proxyId: "never-send.mp4",
    sourceHash: "never-send-hash",
    frames: 90,
    wavId: "source.wav",
  };
  for (const k of [...asset.keyframeIds, asset.wavId])
    writeFileSync(join(path, k), "fixture");
  const shot = (inFrame: number) => [
    {
      inFrame,
      outFrame: inFrame + 30,
      clipId: "c1",
      keepOriginalAudio: false,
    },
  ];
  const outputs = [
    {
      transcript: [
        {
          inFrame: 2,
          outFrame: 24,
          text: "Un día especial.",
          intent: "tender",
        },
      ],
      voice: [],
      laughter: [],
    },
    { description: "Lago", emotionScore: 0.7, visualQuality: 0.82 },
    { opening: shot(0), middle: shot(30), closing: shot(60) },
  ];
  const requests: string[] = [];
  const transport = vi.fn(async (_url: unknown, init: RequestInit) => {
    requests.push(String(init.body));
    if (requests.length === 1)
      return Response.json(
        {
          error: { message: "retry", code: 429, status: "RESOURCE_EXHAUSTED" },
        },
        { status: 429 },
      );
    return Response.json({
      candidates: [
        {
          content: {
            role: "model",
            parts: [{ text: JSON.stringify(outputs.shift()) }],
          },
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
    const { AiServiceLive } = await import("../src/server/effect/services/ai");
    const flow = Effect.gen(function* () {
      const ai = yield* AiService;
      const clip = yield* ai.index(asset);
      expect(clip.transcript?.[0].intent).toBe("tender");
      const cat = S.decodeUnknownSync(Catalog)({
        version: 1,
        projectId: "p",
        fps: 30,
        targetFrames: 90,
        clips: [clip],
      });
      return yield* ai.direct(cat, {
        musicHash: "hidden",
        beats: [],
        onsets: [],
        method: "none",
        confidence: null,
      });
    }).pipe(Effect.provide(AiServiceLive(project)));
    await expect(Effect.runPromise(flow)).rejects.toMatchObject({
      _tag: "AiError",
    });
    expect(requests).toHaveLength(0);
    project.consent = true;
    const draft = await Effect.runPromise(flow);
    expect(draft.acts).toHaveLength(3);
    expect(draft.acts.flat().every((c) => c.clipId === asset.clipId)).toBe(
      true,
    );
    expect(requests.at(-1)).not.toContain(asset.clipId);
    expect(await Effect.runPromise(flow)).toEqual(draft);
    expect(requests).toHaveLength(4);
    expect(requests.at(-1)).not.toMatch(
      /never-send|source.wav|inlineData|hidden/,
    );
    expect(project.usage).toHaveLength(3);
    project.run.operation = "direct";
    transport.mockResolvedValueOnce(
      Response.json({
        candidates: [
          {
            content: {
              role: "model",
              parts: [{ text: '{"opening":[{"private":"never-send' }],
            },
            finishReason: "MAX_TOKENS",
          },
        ],
        usageMetadata: {
          promptTokenCount: 23,
          candidatesTokenCount: 7,
          totalTokenCount: 30,
        },
      }),
    );
    await expect(Effect.runPromise(flow)).rejects.toMatchObject({
      _tag: "AiError",
      reason: expect.stringMatching(/Montaje.*límite de tokens/),
    });
    expect(transport).toHaveBeenCalledTimes(5);
    expect(project.usage?.at(-1)).toMatchObject({
      stage: "director",
      input: 23,
      output: 7,
    });
    project.run.operation = undefined;
    expect(await Effect.runPromise(flow)).toEqual(draft);
    expect(transport).toHaveBeenCalledTimes(5);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});
