import {
  beforeEach,
  afterEach,
  beforeAll,
  afterAll,
  test,
  vi,
  expect,
} from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  googleStatus,
  photosSetting,
  geminiSetting,
  agentSetting,
  oauthClient,
  parseGeminiKey,
  type Service,
  type Vault,
} from "../src/server/google/credentials";
import { editGoogle } from "../src/server/google/macos";
import { checkGemini } from "../src/server/google/check";

const host = "http://127.0.0.1:3000";
const redirect = host + "/api/google-photos";
const sampleKey = "synthetic_gemini_credential";
const example = {
  client_id: "1234-example.apps.googleusercontent.com",
  client_secret: "test-photos-only",
  project_id: "private-project",
  redirect_uris: [redirect, "https://example.com/other"],
};
const storage = new Map<Service, string>();
const vault: Vault = (service) => ({
  getPassword: () => storage.get(service) ?? null,
  setPassword: (value) => {
    storage.set(service, value);
  },
  deletePassword: () => storage.delete(service),
});
const root = mkdtempSync(join(tmpdir(), "heirloom-google-"));
let manage: typeof import("../src/server/functions/google.server").manageGoogle;
beforeAll(async () => {
  vi.stubEnv("WORKSPACE_ROOT", join(root, "workspace"));
  vi.stubEnv("IMPORT_ROOT", join(root, "imports"));
  manage = (await import("../src/server/functions/google.server")).manageGoogle;
});
beforeEach(() => {
  storage.clear();
  for (const key of [
    "GOOGLE_PHOTOS_CLIENT_TYPE",
    "GOOGLE_PHOTOS_CLIENT_ID",
    "GOOGLE_PHOTOS_CLIENT_SECRET",
    "GOOGLE_GENERATIVE_AI_API_KEY",
    "HEIRLOOM_AGENT_GEMINI_API_KEY",
    "HEIRLOOM_AGENT_OPENAI_API_KEY",
    "GEMINI_API_KEY",
    "VISION_MODEL",
    "TRANSCRIPTION_MODEL",
    "DIRECTOR_MODEL",
  ])
    vi.stubEnv(key, "");
});
afterEach(() => vi.unstubAllGlobals());
test("el director separa las tres claves y respeta cancelación, borrado y entorno", async () => {
  const agent = "synthetic_key_for_gemini_agent",
    other = "sk-fictitious_for_tests_only";
  await editGoogle("setGemini", redirect, vault, async () => sampleKey);
  for (const [provider, action, remove, key, wrong] of [
    ["gemini", "setAgentGoogle", "removeAgentGoogle", agent, other],
    ["openai", "setAgentOpenAI", "removeAgentOpenAI", other, agent],
  ] as const) {
    expect(agentSetting(provider, vault).source).toBe("missing");
    const result = await editGoogle(action, redirect, vault, async () => key);
    expect(result).not.toContain(key);
    await editGoogle(action, redirect, vault, async () => "");
    await expect(
      editGoogle(action, redirect, vault, async () => wrong),
    ).rejects.toThrow(/clave/);
    await editGoogle(remove, redirect, vault, async () => "");
    expect(agentSetting(provider, vault)).toEqual({
      source: "keychain",
      value: key,
    });
    const name = "HEIRLOOM_AGENT_" + provider.toUpperCase() + "_API_KEY";
    vi.stubEnv(name, key + "_env");
    expect(agentSetting(provider, vault)).toEqual({
      source: "environment",
      value: key + "_env",
    });
    await expect(
      editGoogle(remove, redirect, vault, async () => "ok"),
    ).rejects.toThrow(/entorno/);
    vi.stubEnv(name, "");
    await editGoogle(remove, redirect, vault, async () => "ok");
    expect(agentSetting(provider, vault).source).toBe("missing");
    expect(geminiSetting(vault).value).toBe(sampleKey);
  }
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(root, { recursive: true, force: true });
});

test.each(["installed", "web"])(
  "alta, sustitución, cancelación y borrado de un cliente %s sin exponer credenciales",
  async (kind) => {
    const ask = async () => JSON.stringify({ [kind]: example });
    expect(googleStatus(redirect, vault)).toMatchObject({
      mac: true,
      photos: "missing",
      gemini: "missing",
    });
    const reply = await editGoogle("setPhotos", redirect, vault, ask);
    await editGoogle("setGemini", redirect, vault, async () => sampleKey);
    const status = googleStatus(redirect, vault);
    expect(status).toMatchObject({
      photos: "keychain",
      kind,
      gemini: "keychain",
    });
    for (const data of [
      sampleKey,
      example.client_secret,
      example.client_id,
      example.project_id,
    ])
      expect(JSON.stringify({ reply, status })).not.toContain(data);
    expect(storage.get("photos")).not.toMatch(/private-project|example.com/);
    expect(photosSetting(vault).value?.secret).toBe(example.client_secret);
    expect(photosSetting(vault).value?.redirects).toEqual(
      kind === "web" ? [redirect] : undefined,
    );
    await editGoogle("setGemini", redirect, vault, async () => "");
    expect(geminiSetting(vault).value).toBe(sampleKey);
    await expect(
      editGoogle("setGemini", redirect, vault, async () => "bad"),
    ).rejects.toThrow(/Studio/);
    expect(geminiSetting(vault).value).toBe(sampleKey);
    await editGoogle(
      "setGemini",
      redirect,
      vault,
      async () => sampleKey + "_rotated",
    );
    expect(geminiSetting(vault).value).toBe(sampleKey + "_rotated");
    await editGoogle("removePhotos", redirect, vault, async () => "");
    expect(storage.has("photos")).toBe(true);
    await editGoogle("removePhotos", redirect, vault, async () => "ok");
    await editGoogle("removeGemini", redirect, vault, async () => "ok");
    expect(storage.size).toBe(0);
  },
);

test("rechaza clientes y retornos incompatibles sin reemplazar la configuración", async () => {
  for (const doc of [
    "{",
    "{}",
    '{"type":"service_account"}',
    JSON.stringify({ installed: example, web: example }),
    JSON.stringify({ web: { ...example, client_secret: "" } }),
    JSON.stringify({ web: { ...example, redirect_uris: [] } }),
  ])
    expect(() => oauthClient(doc)).toThrow(/cliente/);
  const wrong = async () =>
    JSON.stringify({
      web: {
        ...example,
        redirect_uris: ["http://localhost:3000/api/google-photos"],
      },
    });
  await expect(editGoogle("setPhotos", redirect, vault, wrong)).rejects.toThrow(
    redirect,
  );
  expect(storage.size).toBe(0);
  expect(() =>
    oauthClient(
      JSON.stringify({ web: { ...example, client_secret: "****abcd" } }),
    ),
  ).toThrow(/oculto/);
  expect(() => parseGeminiKey(example.client_id)).toThrow();
  expect(() => parseGeminiKey(JSON.stringify(example))).toThrow();
  const locked = () => {
    throw Error("private details");
  };
  expect(googleStatus(redirect, locked)).toMatchObject({
    mac: true,
    photos: "locked",
    gemini: "locked",
  });
});

test("el entorno tiene precedencia sin cruzar secretos ni leer el Llavero en pruebas", async () => {
  const unused = vi.fn(vault);
  vi.stubEnv("GOOGLE_PHOTOS_CLIENT_ID", "environment-only");
  vi.stubEnv("GEMINI_API_KEY", "alias");
  expect(googleStatus(redirect, unused)).toMatchObject({
    photos: "incomplete",
    gemini: "environment",
  });
  expect(geminiSetting(unused).value).toBe("alias");
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", " main-key ");
  expect(geminiSetting(unused).value).toBe("main-key");
  await expect(
    editGoogle("setGemini", redirect, unused, vi.fn()),
  ).rejects.toThrow(/entorno/);
  expect(unused).not.toHaveBeenCalled();
});

function response(output: unknown) {
  return Response.json({
    candidates: [
      {
        content: { role: "model", parts: [{ text: JSON.stringify(output) }] },
        finishReason: "STOP",
      },
    ],
    usageMetadata: {
      promptTokenCount: 10,
      candidatesTokenCount: 5,
      totalTokenCount: 15,
    },
  });
}
const vision = {
  description: "Color rojo.",
  emotionScore: 0,
  visualQuality: 1,
};
const notes = { transcript: [], voice: [], laughter: [] };
const shot = (inFrame: number) => [
  {
    inFrame,
    outFrame: inFrame + 30,
    clipId: "c1",
    keepOriginalAudio: false,
  },
];
const draft = { opening: shot(0), middle: shot(30), closing: shot(60) };
const local = () =>
  new Request(host + "/", { method: "POST", headers: { origin: host } });

test.each([
  [{ ...notes, voice: [{ inFrame: 2, outFrame: 31 }] }, "Tiempos"],
  [
    { ...notes, transcript: [{ inFrame: 2, outFrame: 12, text: " " }] },
    "vacía",
  ],
  [{ ...notes, laughter: [{ inFrame: 2, outFrame: 12 }] }, "silencio"],
  [{ ...notes, voice: null }, "silencio"],
] as const)(
  "la sonda de audio rechaza señales sin respaldo en el silencio (%#)",
  async (audio, reason) => {
    vi.stubEnv("GEMINI_API_KEY", sampleKey);
    const transport = vi
      .fn()
      .mockResolvedValueOnce(response(vision))
      .mockResolvedValueOnce(response(audio));
    vi.stubGlobal("fetch", transport);
    const reply = await manage(local(), "testGemini");
    expect(reply.ok).toBe(false);
    expect(reply.message).toContain("Audio");
    expect(reply.message).toContain(reason);
    expect(transport).toHaveBeenCalledTimes(2);
  },
);

test("la prueba en vivo requiere una orden local y una clave", async () => {
  const transport = vi.fn();
  vi.stubGlobal("fetch", transport);
  await expect(
    manage(new Request(host, { method: "POST" }), "testGemini"),
  ).rejects.toThrow();
  await expect(
    manage(
      new Request(host, {
        method: "POST",
        headers: { origin: "https://example.org" },
      }),
      "testGemini",
    ),
  ).rejects.toThrow();
  expect(await manage(local(), "testGemini")).toMatchObject({
    ok: false,
    message: expect.stringContaining("clave"),
  });
  expect(transport).not.toHaveBeenCalled();
});

test("la sonda usa los tres modelos, el SDK y contratos reales con datos sintéticos y sin claves en URLs o cuerpos", async () => {
  vi.stubEnv("GEMINI_API_KEY", sampleKey);
  vi.stubEnv("VISION_MODEL", "vision-demo");
  vi.stubEnv("TRANSCRIPTION_MODEL", "audio-demo");
  vi.stubEnv("DIRECTOR_MODEL", "director-demo");
  const queue = [vision, notes, draft];
  const mock = vi.fn(async (_url: unknown, _init: RequestInit) =>
    response(queue.shift()),
  );
  vi.stubGlobal("fetch", mock);
  const reply = await manage(local(), "testGemini");
  expect(reply).toMatchObject({ ok: true });
  expect(mock).toHaveBeenCalledTimes(3);
  const bodies = mock.mock.calls.map(([url, init], i) => {
    expect(new Headers(init.headers).get("x-goog-api-key")).toBe(sampleKey);
    expect(String(url)).toBe(
      "https://generativelanguage.googleapis.com/v1beta/models/" +
        ["vision", "audio", "director"][i] +
        "-demo:generateContent",
    );
    expect(String(init.body)).not.toContain(sampleKey);
    const parsed = JSON.parse(String(init.body));
    expect(parsed.generationConfig.responseMimeType).toBe("application/json");
    expect(parsed.generationConfig.responseSchema.type).toBe("object");
    if (i === 2) {
      const { required, properties } = parsed.generationConfig.responseSchema;
      expect(required).toEqual(["opening", "middle", "closing"]);
      for (const name of required)
        expect(properties[name].items.properties.clipId.enum).toEqual(["c1"]);
    }
    return parsed.contents[0].parts;
  });
  expect(bodies[0][1].inlineData.mimeType).toBe("image/png");
  expect(
    Buffer.from(bodies[0][1].inlineData.data, "base64").readUInt32BE(16),
  ).toBe(64);
  expect(bodies[1][1].inlineData.mimeType).toBe("audio/wav");
  const wav = Buffer.from(bodies[1][1].inlineData.data, "base64");
  expect(wav.length).toBe(32044);
  expect(wav.subarray(44).every((v) => v === 0)).toBe(true);
  expect(bodies[2]).toHaveLength(1);
  expect(JSON.stringify(reply)).not.toContain(sampleKey);
});

test.each([
  [400, "rechazó"],
  [403, "acceso"],
  [404, "modelo"],
  [429, "cuota"],
  [503, "disponible"],
] as const)(
  "Gemini %i ofrece un diagnóstico seguro sin reintentos de pago",
  async (code, hint) => {
    vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", sampleKey);
    const transport = vi.fn(async () =>
      Response.json(
        { error: { message: sampleKey, code, status: "FAIL" } },
        { status: code },
      ),
    );
    vi.stubGlobal("fetch", transport);
    const reply = await manage(local(), "testGemini");
    expect(reply.ok).toBe(false);
    expect(reply.message).toContain(hint);
    expect(reply.message).not.toContain(sampleKey);
    expect(transport).toHaveBeenCalledTimes(1);
  },
);

test("respuesta incompleta detiene la prueba, cancelación y doble clic no repiten llamadas", async () => {
  vi.stubEnv("GEMINI_API_KEY", sampleKey);
  const transport = vi
    .fn()
    .mockResolvedValueOnce(response(vision))
    .mockResolvedValueOnce(response({ transcript: "incompleta" }));
  vi.stubGlobal("fetch", transport);
  const first = manage(local(), "testGemini");
  expect((await manage(local(), "testGemini")).message).toContain("en curso");
  expect(await first).toMatchObject({
    ok: false,
    message: expect.stringContaining("Audio"),
  });
  await expect(checkGemini(AbortSignal.abort())).rejects.toThrow(/interrumpió/);
  expect(transport).toHaveBeenCalledTimes(2);
});

test("migra los dos nombres retirados en la prueba y mantiene los demás modelos", async () => {
  vi.stubEnv("GEMINI_API_KEY", sampleKey);
  vi.stubEnv("VISION_MODEL", "gemini-2.5-flash");
  vi.stubEnv("TRANSCRIPTION_MODEL", "gemini-2.5-flash");
  vi.stubEnv("DIRECTOR_MODEL", " gemini-2.5-pro ");
  const status = googleStatus(redirect, vault);
  expect(status.migratedModels).toBe(true);
  expect(status.models).toEqual({
    vision: "gemini-3.5-flash-lite",
    audio: "gemini-3.5-flash-lite",
    director: "gemini-3.8-flash",
  });
  const queue = [vision, notes, draft];
  const transport = vi.fn(async (_url: unknown, _init: RequestInit) =>
    response(queue.shift()),
  );
  vi.stubGlobal("fetch", transport);
  expect(await manage(local(), "testGemini")).toMatchObject({ ok: true });
  expect(
    transport.mock.calls.map(([url]) => String(url).split("/models/")[1]),
  ).toEqual(Object.values(status.models).map((id) => id + ":generateContent"));
  const config = JSON.parse(
    String(transport.mock.calls[2][1].body),
  ).generationConfig;
  expect(config.thinkingConfig).toEqual({ thinkingLevel: "low" });
  expect(process.env.DIRECTOR_MODEL).toBe(" gemini-2.5-pro ");
  vi.stubEnv("VISION_MODEL", "gemini-2.5-flash-lite");
  vi.stubEnv("TRANSCRIPTION_MODEL", "");
  vi.stubEnv("DIRECTOR_MODEL", "custom");
  expect(googleStatus(redirect, vault)).toMatchObject({
    migratedModels: false,
    models: {
      vision: "gemini-2.5-flash-lite",
      audio: "gemini-2.5-flash-lite",
      director: "custom",
    },
  });
});

test.each([
  ["MAX_TOKENS", '{"opening":[', "tokens"],
  ["MAX_TOKENS", JSON.stringify(draft), "tokens"],
  ["SAFETY", "", "filtros"],
  ["STOP", sampleKey, "JSON"],
  ["STOP", JSON.stringify({ ...draft, closing: [] }), "estructura"],
  ["STOP", JSON.stringify({ ...draft, middle: shot(0) }), "tres cortes"],
] as const)(
  "la prueba de montaje identifica %s sin exponer la respuesta ni reintentar (%#)",
  async (finishReason, text, cause) => {
    vi.stubEnv("GEMINI_API_KEY", sampleKey);
    const transport = vi
      .fn()
      .mockResolvedValueOnce(response(vision))
      .mockResolvedValueOnce(response(notes))
      .mockResolvedValueOnce(
        Response.json({
          candidates: [
            { content: { role: "model", parts: [{ text }] }, finishReason },
          ],
        }),
      );
    vi.stubGlobal("fetch", transport);
    const result = await manage(local(), "testGemini");
    expect(result.ok).toBe(false);
    expect(result.message).toContain("Montaje");
    expect(result.message).toContain(cause);
    expect(result.message).not.toContain(sampleKey);
    expect(transport).toHaveBeenCalledTimes(3);
  },
);
