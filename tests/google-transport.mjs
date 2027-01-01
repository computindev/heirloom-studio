// Loaded explicitly in Playwright's Vite and worker processes only. The real
// callback, SDK, ingest, render and QA run. Google never sees a request.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import assert from "node:assert/strict";

if (
  process.env.GOOGLE_GENERATIVE_AI_API_KEY !== "test-google-local-analysis" ||
  process.env.GOOGLE_PHOTOS_CLIENT_ID !== "test-local" ||
  process.env.GOOGLE_PHOTOS_CLIENT_SECRET !== "test-only" ||
  !process.env.HS_TEST_ENV
)
  throw Error("Este transporte solo funciona dentro de Playwright.");
const network = globalThis.fetch;
const cdn = "https://lh3.googleusercontent.com/";
const items = ["PHOTO", "VIDEO"].map((type, index) => ({
  type,
  createTime: "2026-01-0" + (index + 1) + "T00:00:00Z",
  mediaFile: {
    mimeType: index ? "video/mp4" : "image/jpeg",
    baseUrl: cdn + type,
    mediaFileMetadata: index
      ? { videoMetadata: { processingStatus: "READY" } }
      : {},
  },
}));
function answer(prompt) {
  // The 117-frame synthetic recording in finish-here.spec exercises an
  // image failure *after* the audio result was accepted.
  if (prompt.startsWith("Transcribe") && prompt.includes("hasta 117.")) {
    const span = { inFrame: 6, outFrame: 25 };
    return {
      transcript: [{ ...span, text: "Prueba de luciérnagas" }],
      voice: [span],
      laughter: [],
    };
  }
  if (prompt.startsWith("Describe") && prompt.includes("Prueba de luciérnagas"))
    return { description: "", emotionScore: 0.4, visualQuality: 0.8 };
  if (prompt.includes("el color") || prompt.startsWith("Describe"))
    return {
      description: "Patrón de colores",
      emotionScore: 0.3,
      visualQuality: 0.8,
    };
  if (prompt.startsWith("Detecta") || prompt.startsWith("Transcribe"))
    return { transcript: [], voice: [], laughter: [] };
  if (prompt.startsWith("Crea tres")) {
    const [opening, middle, closing] = [0, 30, 60].map((inFrame) => [
      {
        clipId: "c1",
        inFrame,
        outFrame: inFrame + 30,
        keepOriginalAudio: false,
      },
    ]);
    return { opening, middle, closing };
  }
  const { catalog } = JSON.parse(prompt.slice(prompt.indexOf('{"catalog"')));
  assert.deepEqual(
    catalog.clips.map((c) => c.clipId),
    ["c1", "c2"],
  );
  if (catalog.targetFrames === 180) {
    // Valid JSON, impossible edit. The first and last shots overlap.
    const cut = (clipId) => [
      { clipId, inFrame: 0, outFrame: 60, keepOriginalAudio: false },
    ];
    return { opening: cut("c1"), middle: cut("c2"), closing: cut("c1") };
  }
  assert.equal(catalog.targetFrames, 135);
  assert.equal(catalog.clips.length, 2);
  assert.equal(catalog.clips[0].photo, true);
  assert.equal(catalog.clips[1].hasAudio, true);
  const [opening, middle, closing] = [0, 1, 1].map((clip, i) => [
    {
      clipId: catalog.clips[clip].clipId,
      inFrame: i === 2 ? 45 : 0,
      outFrame: i === 2 ? 90 : 45,
      keepOriginalAudio: false,
    },
  ]);
  return { opening, middle, closing };
}

globalThis.fetch = async (input, init) => {
  const url = new URL(input.url ?? input);
  if (["127.0.0.1", "localhost"].includes(url.hostname))
    return network(input, init);
  if (url.hostname === "generativelanguage.googleapis.com") {
    assert.equal(
      new Headers(init?.headers ?? input.headers).get("x-goog-api-key"),
      "test-google-local-analysis",
    );
    const request = JSON.parse(init?.body ?? (await input.text()));
    const prompt = request.contents[0].parts[0].text;
    if (url.pathname.endsWith(":streamGenerateContent")) {
      const plan = JSON.parse(prompt);
      assert.deepEqual(plan.context, []);
      assert.deepEqual(Object.keys(plan).sort(), [
        "context",
        "durationFrames",
        "focus",
        "request",
        "shots",
        "total",
      ]);
      assert.equal(plan.request, "Dale calidez a la película");
      assert.equal(plan.focus, 2);
      const result = {
        reply: "",
        actions: [{ op: "color", shot: 2, text: "sun", amount: 0 }],
      };
      const packet = {
        candidates: [
          {
            content: {
              role: "model",
              parts: [{ text: JSON.stringify(result) }],
            },
            finishReason: "STOP",
          },
        ],
        usageMetadata: {
          promptTokenCount: 12,
          candidatesTokenCount: 8,
          totalTokenCount: 20,
        },
      };
      return new Response("data: " + JSON.stringify(packet) + "\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      });
    }
    return Response.json({
      candidates: [
        {
          content: {
            role: "model",
            parts: [{ text: JSON.stringify(answer(prompt)) }],
          },
          finishReason: "STOP",
        },
      ],
      usageMetadata: {
        promptTokenCount: 5,
        candidatesTokenCount: 5,
        totalTokenCount: 10,
      },
    });
  }
  if (url.href === "https://oauth2.googleapis.com/token") {
    assert.equal(init.body.get("code"), "test-picker");
    assert.equal(init.body.get("client_secret"), "test-only");
    return Response.json({ access_token: "only-in-local-test" });
  }
  assert.equal(
    new Headers(init.headers).get("authorization"),
    "Bearer only-in-local-test",
  );
  if (url.hostname === "photospicker.googleapis.com") {
    if (url.pathname === "/v1/sessions")
      return Response.json({
        id: "fixture",
        pickerUri: "https://photos.google.com/picker/fixture",
        pollingConfig: { pollInterval: "1s", timeoutIn: "120s" },
      });
    if (url.pathname === "/v1/sessions/fixture")
      return Response.json(
        init.method === "DELETE" ? {} : { mediaItemsSet: true },
      );
    if (url.pathname === "/v1/mediaItems")
      return Response.json({ mediaItems: items });
  }
  if (url.href === cdn + "PHOTO=d")
    return new Response(
      execFileSync("ffmpeg", [
        "-loglevel",
        "error",
        "-f",
        "lavfi",
        "-i",
        "testsrc=s=320x180",
        "-vframes",
        "1",
        "-threads",
        "1",
        "-c:v",
        "mjpeg",
        "-f",
        "image2pipe",
        "pipe:1",
      ]),
      { headers: { "Content-Type": "image/jpeg" } },
    );
  if (url.href === cdn + "VIDEO=dv")
    return new Response(
      readFileSync(join(process.env.IMPORT_ROOT, "Prueba", "B.mp4")),
      { headers: { "Content-Type": "video/mp4" } },
    );
  throw Error("Solicitud externa inesperada en la prueba local.");
};
