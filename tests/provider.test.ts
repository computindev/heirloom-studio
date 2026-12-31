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
    clipId: "a",
    keyframeIds: ["k1", "k2", "k3"],
    proxyId: "never-send.mp4",
    sourceHash: "never-send-hash",
    frames: 90,
    wavId: "source.wav",
  };
  for (const k of [...asset.keyframeIds, asset.wavId])
    writeFileSync(join(path, k), "fixture");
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
    {
      acts: [0, 30, 60].map((inFrame) => [
        {
          inFrame,
          outFrame: inFrame + 30,
          clipId: "a",
          keepOriginalAudio: false,
        },
      ]),
    },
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
    expect(await Effect.runPromise(flow)).toEqual(draft);
    expect(requests).toHaveLength(4);
    expect(requests.at(-1)).not.toMatch(
      /never-send|source.wav|inlineData|hidden/,
    );
    expect(project.usage).toHaveLength(3);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    rmSync(dir, { recursive: true, force: true });
  }
});
