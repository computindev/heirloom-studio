import { afterAll, afterEach, beforeEach, expect, test, vi } from "vitest";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { format } from "node:util";
import { clean } from "../src/arrange";
import { plainLook, type Turn } from "../src/agent/types";
import { assemble, compile } from "../src/server/editorial/bounds";
import { contextFor } from "../src/server/agent/model";
import { readPlan, readTurn } from "../src/server/agent/contract";

const dir = mkdtempSync(join(tmpdir(), "hs-byok-"));
vi.stubEnv("WORKSPACE_ROOT", join(dir, "work"));
vi.stubEnv("IMPORT_ROOT", join(dir, "inputs"));
vi.stubEnv("HS_TEST_ENV", "1");
mkdirSync(join(dir, "inputs", "PRIVADO-carpeta"), { recursive: true });
const db = await import("../src/server/jobs/db");
const { askStudio, agentConnections } =
  await import("../src/server/agent/turn.server");
const { folders, music } = db.sources();
const gemini = "AIzaPRIVADO-asistente-ejemplo-12345678";
const analysis = "AIzaPRIVADO-analisis-ejemplo-87654321";
const openai = "sk-PRIVADO-openai-ejemplo-12345678";
const action = { op: "title", shot: 1, amount: 0, text: "Árbol" };
const localRequest = (signal?: AbortSignal) =>
  new Request("http://localhost:3000/chat", {
    method: "POST",
    headers: { origin: "http://localhost:3000" },
    signal,
  });

function sample() {
  const { projectId } = db.command({
    commandId: crypto.randomUUID(),
    action: "create",
    folderId: folders[0].id,
    musicId: music[0].id,
    name: "PRIVADO-nombre",
    targetFrames: 90,
    finish: {
      ...plainLook,
      title: "PRIVADO-título",
      credit: "PRIVADO-crédito",
    },
  });
  const p = db.claim(projectId)!;
  p.excluded = ["/Users/PRIVADO/ruta/foto.jpg"];
  p.catalog = {
    version: 1,
    projectId,
    fps: 30,
    targetFrames: 90,
    clips: [
      {
        clipId: "PRIVADO-clip",
        sourceHash: "PRIVADO-hash",
        frames: 120,
        hasAudio: true,
        proxyId: "PRIVADO.mp4",
        keyframeIds: ["PRIVADO-1", "PRIVADO-2", "PRIVADO-3"],
        description: "PRIVADO-etiqueta",
        transcript: [{ inFrame: 20, outFrame: 40, text: "PRIVADO-diálogo" }],
        voice: null,
        laughter: null,
        emotionScore: null,
        visualQuality: null,
      },
    ],
  };
  p.edl = compile(assemble(p.catalog), p.catalog, p.revision);
  expect(db.update(p, "succeeded")).toBe(true);
  return db.get(projectId);
}
let p: ReturnType<typeof sample>;
function turn(patch: Partial<Turn> = {}): Turn {
  return {
    projectId: p.id,
    expectedRevision: p.revision,
    expectedCatalogHash: p.edl!.catalogHash,
    provider: "gemini",
    remote: true,
    useAnalysisKey: false,
    message: "Añade un título",
    context: ["Escoge una palabra"],
    shot: 2,
    previous: {
      acts: clean(p.edl!),
      finish: { ...plainLook, title: "PRIVADO-borrador" },
    },
    ...patch,
  };
}
const ask = (patch?: Partial<Turn>, signal?: AbortSignal) =>
  askStudio(localRequest(signal), turn(patch));

// Keep the actual provider serialization and event decoders. Only HTTP is simulated.
function stream(
  provider: "gemini" | "openai",
  raw = JSON.stringify({ reply: "", actions: [action] }),
) {
  if (provider === "gemini") {
    return new Response(
      "data: " +
        JSON.stringify({
          candidates: [
            {
              content: { role: "model", parts: [{ text: raw }] },
              finishReason: "STOP",
            },
          ],
          usageMetadata: {
            promptTokenCount: 12,
            candidatesTokenCount: 8,
            totalTokenCount: 20,
          },
        }) +
        "\n\n",
      { headers: { "Content-Type": "text/event-stream" } },
    );
  }
  const out = {
    id: "resp-fixture",
    object: "response",
    status: "completed",
    model: "gpt-6.1-terra",
    output: [
      {
        type: "message",
        id: "msg-fixture",
        role: "assistant",
        status: "completed",
        content: [{ type: "output_text", annotations: [], text: raw }],
      },
    ],
    usage: { input_tokens: 15, output_tokens: 9, total_tokens: 24 },
  };
  const events = [
    {
      type: "response.created",
      response: { ...out, status: "in_progress", output: [] },
    },
    {
      type: "response.output_item.added",
      output_index: 0,
      item: { ...out.output[0], content: [] },
    },
    {
      type: "response.output_text.delta",
      output_index: 0,
      content_index: 0,
      item_id: "msg-fixture",
      delta: raw,
    },
    {
      type: "response.output_text.done",
      output_index: 0,
      content_index: 0,
      item_id: "msg-fixture",
      text: raw,
    },
    { type: "response.output_item.done", output_index: 0, item: out.output[0] },
    { type: "response.completed", response: out },
  ];
  return new Response(
    events
      .map((e) => "event: " + e.type + "\ndata: " + JSON.stringify(e) + "\n\n")
      .join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  );
}
const transport = vi.fn<typeof fetch>();
const logs: string[] = [];
beforeEach(() => {
  p = sample();
  vi.stubEnv("HEIRLOOM_AGENT_GEMINI_API_KEY", gemini);
  vi.stubEnv("HEIRLOOM_AGENT_OPENAI_API_KEY", openai);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", analysis);
  vi.stubEnv("OPENAI_LOG", "debug");
  vi.stubGlobal(
    "fetch",
    transport.mockReset().mockRejectedValue(Error("No hay red")),
  );
  logs.length = 0;
  for (const method of [
    "log",
    "error",
    "warn",
    "debug",
    "info",
    "dir",
  ] as const)
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      logs.push(format(...args));
    });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  expect(logs.join(" ")).not.toMatch(
    /PRIVADO|Añade un título|Escoge una palabra/,
  );
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

for (const provider of ["gemini", "openai"] as const) {
  const tokens = provider === "gemini" ? 20 : 24;
  test(
    provider +
      " leaves grandparents edit decisions and card text on this device",
    async () => {
      const message = "Make a version for the grandparents.";
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [{ op: "grandparents", shot: 2, amount: 0, text: "" }],
          }),
        ),
      );
      const reply = await ask({ provider, message });
      const local = await ask({ provider: "local", remote: false, message });
      expect(reply).toEqual({ ...local, tokens });
      expect(reply.candidate?.finish).toMatchObject({
        largeCards: true,
        title: "PRIVADO-borrador",
      });
      expect(await new Request(...transport.mock.calls[0]).text()).not.toMatch(
        /PRIVADO|sourceHash|inFrame/,
      );
      expect(db.get(p.id)).toEqual(p);
    },
  );
  test.each([
    ["Remove the repetitive shots.", "deduplicate"],
    [
      "Make a shorter version without losing the important moments.",
      "shorterFilm",
    ],
  ] as const)(
    provider + " leaves evidence checks on the local cut · %s",
    async (message, op) => {
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [{ op, shot: 2, amount: 0, text: "" }],
          }),
        ),
      );
      const result = await ask({ provider, message });
      const local = await ask({ provider: "local", remote: false, message });
      expect(result).toEqual({ ...local, tokens });
      expect(result).toMatchObject({
        hasUnconfirmedRequests: true,
        changes: [],
      });
      expect(JSON.stringify(result)).not.toContain("PRIVADO");
    },
  );
  test(
    provider +
      " acepta el nivel solicitado sin cambiar otras tomas ni abrir otro micrófono",
    async () => {
      const draft = turn().previous!;
      const acts = draft.acts.map((act, i) =>
        act.map((x) => ({ ...x, keepOriginalAudio: i === 2 })),
      );
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [{ op: "shotGain", shot: 3, amount: 9, text: "" }],
          }),
        ),
      );
      const result = await ask({
        provider,
        previous: { ...draft, acts },
        message: "Baja el sonido original de la toma 3 en 9 dB",
      });
      expect(result.candidate?.acts.flat(), result.answer).toEqual([
        ...acts.slice(0, 2).flat(),
        { ...acts[2][0], originalReduction: 9 },
      ]);
      expect(result.tokens).toBe(tokens);
    },
  );
  test.each([
    ["Baja el sonido original de la toma 2 en 6 dB", "gain", 2, 6],
    ["Baja el sonido original de la toma 2 en 6 dB", "shotGain", 1, 6],
    ["Lower the original sound of shot 2 by 6 dB", "shotGain", 2, 9],
    ["Restaura el nivel original de la toma 1", "gain", 1, 0],
    ["Baja la música en 6 dB", "shotGain", 1, 6],
    ["Remove the repetitive shots.", "shorterFilm", 1, 0],
    ["Empieza la grabación en 1:09,40", "slip", 1, 30],
    ["Desplaza la toma 1 en 1 segundo", "passage", 1, 0],
    [
      "Make a shorter version without losing the important moments.",
      "shorten",
      1,
      15,
    ],
    ["Color cálido", "deduplicate", 1, 0],
    ["Termina con la foto 4", "cutaway", 3, 4],
    ["Cambia la foto de la toma 2 por la foto 4", "replacePhoto", 2, 3],
    ["Pon la foto 4 en la toma 2", "replacePhoto", 2, 4],
    ["Make a version for the grandparents.", "shorterFilm", 2, 0],
    ["Color cálido", "grandparents", 2, 0],
    ["Reduce el viento", "gain", 2, 6],
    ["Deja el sonido original sin filtro", "reduceWind", 2, 1],
    ["Quita el filtro de viento", "reduceWind", 2, 1],
    ["Menos viento", "gain", 2, 6],
    ["Color cálido", "reduceWind", 2, 1],
    ["Un final más tranquilo", "quietReturn", 2, 1],
    ["Un final más tranquilo", "musicBridge", 2, 1],
    ["Keep the piano low over the last photo", "ending", 2, 1],
    ["Mantener la música baja al pasar a las fotos", "duck", 2, 18],
    ["Smooth the music between shots", "duck", 2, 14],
    ["Ease the music back in", "ending", 2, 1],
    ["No bajes la voz de la toma 2", "shotGain", 2, 6],
    ["Apaga el sonido original de la toma 2", "gain", 1, 12],
    ["Move shot 1 to the end; lower the crowd by 9 dB", "shotGain", 2, 9],
    ["Hold shot 2 and lower the original sound by 6 dB", "gain", 2, 6],
    [
      "Include more photographs and lower the original sound by 6 dB",
      "shotGain",
      2,
      6,
    ],
  ] as const)(
    provider + " mantiene el alcance y los decibelios · %s · %s · %i · %i",
    async (message, op, shot, amount) => {
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [{ op, shot, text: "", amount }],
          }),
        ),
      );
      const result = await ask({ provider, message });
      expect(result).toMatchObject({ error: true, changes: [], tokens });
      expect(result.answer).toContain("propuesta válida");
      expect(result.candidate).toBeUndefined();
    },
  );
  test(
    provider +
      " checks the microphone on device after a consented wind request",
    async () => {
      const message = "Reduce el viento";
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [{ op: "reduceWind", shot: 2, amount: 1, text: "" }],
          }),
        ),
      );
      const result = await ask({ provider, message });
      const offline = await ask({ provider: "local", remote: false, message });
      expect(result).toEqual({ ...offline, tokens });
      expect(result).toMatchObject({ error: true, changes: [] });
      expect(result.answer).toContain("grabación continua");
      const sent = await new Request(...transport.mock.calls[0]).text();
      expect(sent).not.toMatch(/PRIVADO|sourceHash|fieldRecording|clipId/);
    },
  );
  test(
    provider + " cannot drop the second half of a wind request",
    async () => {
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [action],
          }),
        ),
      );
      const result = await ask({
        provider,
        message: "Reduce el viento y conserva su voz",
      });
      expect(result.changes).toEqual([]);
      expect(result.candidate).toBeUndefined();
      expect(result.answer).toContain("Pide los demás cambios");
    },
  );
  test(
    provider +
      " no autoriza un cambio de micrófono adicional al ajustar el nivel",
    async () => {
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [
              { op: "scene", shot: 2, text: "con audio", amount: 0 },
              { op: "shotGain", shot: 2, text: "", amount: 6 },
            ],
          }),
        ),
      );
      const result = await ask({
        provider,
        message: "Baja el sonido original de la toma 2 en 6 dB",
      });
      expect(result).toMatchObject({ error: true, changes: [], tokens });
      expect(result.answer).toContain("propuesta válida");
    },
  );
  test(
    provider + " cannot use a remote operation to override a protected shot",
    async () => {
      db.command({
        action: "save",
        projectId: p.id,
        commandId: crypto.randomUUID(),
        expectedRevision: p.revision,
        expectedCatalogHash: p.edl!.catalogHash,
        keepShot: 2,
        draft: { acts: clean(p.edl!) },
      });
      const saved = db.claim(p.id)!;
      db.update(saved, "succeeded");
      p = db.get(p.id);
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [{ op: "shorten", shot: 2, amount: 1, text: "" }],
          }),
        ),
      );
      const reply = await ask({
        provider,
        message: "Acorta la toma 2 un fotograma",
      });
      expect(reply).toMatchObject({ error: true, tokens, changes: [] });
      expect(reply.answer).toMatch(/toma protegida/);
      const body = await new Request(...transport.mock.calls[0]).text();
      expect(body).not.toMatch(/PRIVADO|keptMoment|sourceHash|inFrame/);
      expect(db.get(p.id)).toEqual(p);
    },
  );
  test(
    provider +
      " envía solo texto autorizado y datos técnicos, usa su propia clave y comunica el consumo",
    async () => {
      transport.mockResolvedValueOnce(stream(provider));
      const start = db.get(p.id);
      const reply = await ask({ provider });
      expect(reply).toMatchObject({
        tokens,
        candidate: { finish: { title: "Árbol" } },
      });
      expect(db.get(p.id)).toEqual(start);
      expect(transport).toHaveBeenCalledTimes(1);
      const sent = new Request(...transport.mock.calls[0]);
      const body = await sent.json();
      const context = contextFor(p, turn({ provider }));
      expect(context).toEqual({
        request: "Añade un título",
        context: ["Escoge una palabra"],
        focus: 2,
        total: 3,
        durationFrames: 90,
        shots: [1, 2, 3].map((shot) => ({
          shot,
          frames: 30,
          hasAudio: true,
          mic: false,
          music: true,
        })),
      });
      const visible = sent.url + JSON.stringify(body);
      for (const word of [
        "PRIVADO",
        p.id,
        p.run.id,
        p.folderId,
        p.musicId,
        p.edl!.catalogHash,
        p.edl!.beatsHash,
      ])
        expect(visible).not.toContain(word);
      expect(JSON.stringify(body)).toContain("Añade un título");
      expect(JSON.stringify(body)).toContain("Escoge una palabra");
      if (provider === "gemini") {
        expect(sent.url).toMatch(
          /^https:\/\/generativelanguage.googleapis.com\//,
        );
        expect(sent.url).toContain("/models/gemini-3.5-flash-lite:");
        expect(sent.headers.get("x-goog-api-key")).toBe(gemini);
        expect(body.generationConfig).toMatchObject({
          responseMimeType: "application/json",
          maxOutputTokens: 2048,
        });
      } else {
        expect(sent.url).toBe("https://api.openai.com/v1/responses");
        expect(sent.headers.get("authorization")).toBe("Bearer " + openai);
        expect(body).toMatchObject({
          model: "gpt-6.1-terra",
          store: false,
          max_output_tokens: 2048,
        });
      }
    },
  );
  test(
    provider +
      " descarta un formato inválido sin repetir la consulta ni ocultar los tokens",
    async () => {
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [{ ...action, op: "export", text: "PRIVADO-ruta" }],
          }),
        ),
      );
      const result = await ask({ provider });
      expect(result).toMatchObject({ error: true, changes: [], tokens });
      expect(result.candidate).toBeUndefined();
      expect(result.answer).not.toContain("PRIVADO");
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );
  test.each([401, 404, 429, 503])(
    provider +
      " no reintenta un error HTTP %i ni devuelve el detalle del proveedor",
    async (status) => {
      transport.mockImplementation(async () =>
        Response.json(
          {
            error: {
              code: status,
              message: "PRIVADO " + openai + " /Users/PRIVADO/video.mp4",
            },
          },
          { status },
        ),
      );
      const reply = await ask({ provider });
      expect(transport).toHaveBeenCalledTimes(1);
      expect(reply.error).toBe(true);
      expect(reply.tokens).toBeUndefined();
      expect(reply.answer).not.toContain("PRIVADO");
      if (status === 429) expect(reply.answer).toContain("límite");
      if (status === 401) expect(reply.answer).toContain("clave");
      if (status === 404) {
        expect(reply.answer).toContain(
          provider === "openai" ? "gpt-6.1-terra" : "gemini-3.5-flash-lite",
        );
        expect(reply.answer).toContain("local");
        expect(reply.candidate).toBeUndefined();
      }
    },
  );
  test(
    provider + " rechaza una foto que solo nombró el proveedor",
    async () => {
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [{ op: "cutaway", amount: 2, text: "foto", shot: 2 }],
          }),
        ),
      );
      const result = await ask({
        provider,
        message: "Pon la foto 5 en la toma 2",
      });
      expect(result).toMatchObject({ error: true, changes: [], tokens });
      expect(result.answer).toContain("propuesta válida");
    },
  );
  test(
    provider + " no cambia el micrófono para ilustrar la voz existente",
    async () => {
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: [
              { op: "scene", amount: 0, text: "con audio", shot: 2 },
              { op: "photos", amount: 0, text: "", shot: 2 },
            ],
          }),
        ),
      );
      const result = await ask({
        provider,
        message: "Conserva la voz original mientras muestras las fotos.",
        shot: 2,
      });
      expect(result).toMatchObject({ error: true, changes: [], tokens });
      expect(result.candidate).toBeUndefined();
    },
  );
  test.each([
    [
      "Pon la foto 6 en la toma 2; pon la foto 17 en la toma 3",
      [
        [17, 2],
        [6, 3],
      ],
    ],
    ["Don't use photo 6. Use photo 17 in shot 2", [[6, 2]]],
    ["Pon la foto 6 en la toma 2", [[6, 1]]],
  ] as const)(
    provider + " vincula cada número de foto con su toma, %s",
    async (message, pairs) => {
      transport.mockResolvedValueOnce(
        stream(
          provider,
          JSON.stringify({
            reply: "",
            actions: pairs.map(([amount, shot]) => ({
              op: "cutaway",
              amount,
              text: "foto",
              shot,
            })),
          }),
        ),
      );
      const result = await ask({ provider, message });
      expect(result).toMatchObject({ error: true, changes: [], tokens });
      expect(result.answer).toContain("propuesta válida");
    },
  );
  test(
    provider +
      " no interpreta cifras de una respuesta incompleta como códigos HTTP",
    async () => {
      transport.mockResolvedValueOnce(
        stream(provider, '{"reply":"PRIVADO 429 401'),
      );
      const result = await ask({ provider });
      expect(result).toMatchObject({ error: true, changes: [], tokens });
      expect(result.answer).toContain("propuesta válida");
      expect(transport).toHaveBeenCalledTimes(1);
    },
  );
}

test("la clave de análisis solo se usa por petición expresa en Gemini", async () => {
  vi.stubEnv("HEIRLOOM_AGENT_GEMINI_API_KEY", "");
  expect(agentConnections(localRequest())).toEqual({
    gemini: "missing",
    openai: "environment",
  });
  for (const patch of [
    {},
    { remote: false, useAnalysisKey: true },
    { provider: "openai" as const, useAnalysisKey: true },
  ]) {
    expect((await ask(patch)).error).toBe(true);
  }
  expect(transport).not.toHaveBeenCalled();
  transport.mockResolvedValueOnce(stream("gemini"));
  expect((await ask({ useAnalysisKey: true })).tokens).toBe(20);
  expect(
    new Request(...transport.mock.calls[0]).headers.get("x-goog-api-key"),
  ).toBe(analysis);
});
test("la edición local y las órdenes sin consentimiento, inválidas o desactualizadas no hacen solicitudes", async () => {
  expect(
    (await ask({ provider: "local", remote: false, message: "título Árbol" }))
      .candidate?.finish.title,
  ).toBe("Árbol");
  for (const patch of [
    { remote: false },
    { provider: "openai" as const, remote: false },
    { message: openai },
    { context: [gemini] },
    { expectedRevision: 2 },
    { expectedCatalogHash: "otro" },
    { shot: 4 },
    { previous: { ...turn().previous!, acts: [[], [], []] } },
    { message: "  " },
  ])
    expect((await ask(patch)).error).toBe(true);
  expect(transport).not.toHaveBeenCalled();
});
test.each([
  "Show how this place has changed over the years.",
  "Muéstrame cómo ha cambiado este lugar con los años.",
  "¿Cómo ha cambiado este sitio con el paso de los años?",
  "Enséñame cómo cambió este lugar a lo largo de los años",
])(
  "el cuaderno se ofrece en local aunque se haya elegido un proveedor: %s",
  async (message) => {
    const before = db.get(p.id);
    const reply = await ask({ message, provider: "openai", remote: false });
    expect(reply).toEqual({
      answer: expect.stringMatching(/^(Compare images|Compara imágenes)/),
      changes: [],
      nextStep: {
        kind: "open_place_history",
        href: "/projects/" + p.id + "/catalog#lugares",
        requiresConfirmation: true,
        readOnly: true,
      },
    });
    expect(transport).not.toHaveBeenCalled();
    expect(db.get(p.id)).toEqual(before);
  },
);

test("si la edición cambia durante la consulta se descarta la respuesta y se muestran los tokens", async () => {
  transport.mockImplementationOnce(async () => {
    db.command({
      commandId: crypto.randomUUID(),
      action: "edit",
      projectId: p.id,
      expectedRevision: p.revision,
      cutId: p.edl!.acts[0][0].cutId,
      change: { op: "shorten", frames: 1 },
    });
    return stream("gemini");
  });
  const result = await ask();
  expect(result).toMatchObject({ error: true, tokens: 20, changes: [] });
  expect(result.answer).toContain("Cambió");
  expect(result.candidate).toBeUndefined();
  expect(db.get(p.id).revision).toBe(2);
});
test("la validación rechaza campos libres, más de tres mensajes, operaciones inválidas y límites excesivos", () => {
  for (const patch of [
    { file: "a" },
    { context: ["a", "b", "c", "d"] },
    { message: "a".repeat(601) },
    { provider: "externo" },
  ])
    expect(() => readTurn({ ...turn(), ...patch })).toThrow();
  for (const actions of [
    [{ ...action, extra: true }],
    [{ ...action, amount: 0.5 }],
    [{ ...action, op: "save" }],
    Array(9).fill(action),
  ])
    expect(() => readPlan({ reply: "", actions })).toThrow();
});

test.each(["gemini", "openai"] as const)(
  "%s propaga la cancelación en curso, sin reintentar ni devolver detalles",
  async (provider) => {
    const controller = new AbortController();
    let stopped = false;
    transport.mockImplementationOnce(async (input, init) => {
      const signal = new Request(input, init).signal;
      controller.abort(Error("PRIVADO-cancelar"));
      stopped = signal.aborted;
      signal.throwIfAborted();
      return stream(provider);
    });
    const result = await ask({ provider }, controller.signal);
    expect(stopped).toBe(true);
    expect(result).toMatchObject({
      answer: "Consulta cancelada.",
      error: true,
      changes: [],
    });
    expect(transport).toHaveBeenCalledTimes(1);
  },
);
test.each(["gemini", "openai"] as const)(
  "%s vuelve a comprobar el proyecto al enviar una consulta ya autorizada",
  async (provider) => {
    const answer = ask({ provider });
    // The initial snapshot is valid. Another action supersedes it while
    // the adapter loads, before the request is handed to fetch.
    db.command({
      action: "render",
      commandId: crypto.randomUUID(),
      projectId: p.id,
      expectedRevision: p.revision,
    });
    expect(await answer).toMatchObject({ error: true });
    expect(transport).not.toHaveBeenCalled();
  },
);
test("no inicia una consulta cancelada ni envía claves mal formadas o cruzadas", async () => {
  expect((await ask({}, AbortSignal.abort(Error("PRIVADO")))).answer).toContain(
    "cancelada",
  );
  vi.stubEnv("HEIRLOOM_AGENT_GEMINI_API_KEY", openai);
  vi.stubEnv("HEIRLOOM_AGENT_OPENAI_API_KEY", gemini);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "inválida");
  for (const patch of [
    {},
    { provider: "openai" as const },
    { useAnalysisKey: true },
  ])
    expect((await ask(patch)).answer).toContain("clave");
  expect(transport).not.toHaveBeenCalled();
});
test("los rechazos de contrato no imprimen los datos rechazados", () => {
  expect(() => readTurn({ ...turn(), apiKey: gemini })).toThrow(
    /^Mensaje no válido\.$/,
  );
  expect(() =>
    readPlan({ reply: "PRIVADO", actions: [{ ...action, path: "PRIVADO" }] }),
  ).toThrow(/^Propuesta no válida\.$/);
  expect(() => readPlan({ reply: openai, actions: [] })).toThrow(
    /^Propuesta no válida\.$/,
  );
});

test("cancelled, stale and unconsented wind requests preserve the current edit", async () => {
  const message = "Reduce el viento";
  const local = { provider: "local" as const, remote: false, message };
  expect(await ask(local, AbortSignal.abort())).toMatchObject({
    error: true,
    changes: [],
    answer: "Consulta cancelada.",
  });
  expect(
    await ask({ ...local, expectedRevision: p.revision + 1 }),
  ).toMatchObject({ error: true, changes: [] });
  expect(
    await ask({ provider: "openai", remote: false, message }),
  ).toMatchObject({ error: true, changes: [] });
  expect(transport).not.toHaveBeenCalled();
  expect(db.get(p.id)).toEqual(p);
});
