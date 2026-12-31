import { beforeAll, afterAll, afterEach, expect, test, vi } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const tmp = mkdtempSync(join(tmpdir(), "heirloom-picker-"));
const inputs = join(tmp, "inputs");
const base = "http://127.0.0.1:3000/api/google-photos";
const cdn = "https://lh3.googleusercontent.com/";
const photo = {
  type: "PHOTO",
  createTime: "2026-02-01T00:00:00Z",
  mediaFile: {
    mimeType: "image/jpeg",
    filename: "../../file.jpg",
    baseUrl: cdn + "pic",
  },
};
const video = {
  type: "VIDEO",
  createTime: "2026-01-01T00:00:00Z",
  mediaFile: {
    mimeType: "video/mp4",
    baseUrl: cdn + "movie",
    mediaFileMetadata: { videoMetadata: { processingStatus: "READY" } },
  },
};
let handlers: typeof import("../src/server/functions/google-photos.server");
let picker: typeof import("../src/server/functions/picker.server");
beforeAll(async () => {
  vi.stubEnv("WORKSPACE_ROOT", join(tmp, "data"));
  vi.stubEnv("IMPORT_ROOT", inputs);
  vi.stubEnv("GOOGLE_PHOTOS_CLIENT_ID", "local-test");
  vi.stubEnv("GOOGLE_PHOTOS_CLIENT_TYPE", "web");
  vi.stubEnv("GOOGLE_PHOTOS_CLIENT_SECRET", "test-only");
  handlers = await import("../src/server/functions/google-photos.server");
  picker = await import("../src/server/functions/picker.server");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(tmp, { recursive: true, force: true });
});
function request(
  action: string,
  id?: string,
  origin = "http://127.0.0.1:3000",
  cookie = "",
) {
  return handlers.photos(
    new Request(base, {
      method: "POST",
      headers: {
        origin,
        cookie,
        "Content-Type": "application/json",
        "X-Heirloom-Import": "1",
      },
      body: JSON.stringify({ action, id }),
    }),
  );
}
async function start() {
  const r = await request("start");
  const cookie = r.headers.get("set-cookie")!.split(";")[0];
  const data = await r.json();
  const query = new URL(data.url).searchParams;
  expect(query.get("scope")).toBe(
    "https://www.googleapis.com/auth/photospicker.mediaitems.readonly",
  );
  expect(query.get("code_challenge_method")).toBe("S256");
  expect(query.get("redirect_uri")).toBe(base);
  expect(query.get("state")).toBe(data.id);
  expect(JSON.stringify(data)).not.toContain("test-only");
  const cb = (params: string, c = cookie) =>
    handlers.callback(
      new Request(base + "?state=" + data.id + "&" + params, {
        headers: { cookie: c, "Sec-Fetch-Site": "cross-site" },
      }),
    );
  const status = async () =>
    (await request("status", data.id, undefined, cookie)).json();
  return { id: data.id, cb, status };
}
test("consentimiento local y cancelación sin intercambio de código", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  expect(
    (await request("start", undefined, "https://example.com")).status,
  ).toBe(403);
  const { cb, status } = await start();
  expect((await cb("code=fake", "")).status).toBe(400);
  expect((await cb("error=access_denied")).status).toBe(400);
  expect((await status()).error).toMatch(/autorizó/);
  expect((await cb("code=fake")).status).toBe(400);
  expect(fetch).not.toHaveBeenCalled();
});
test("selector, espera sugerida, páginas, vídeo transcodificado, foto, orden cronológico y cierre", async () => {
  const calls: string[] = [];
  const mock = vi.fn(async (url: string, init: RequestInit) => {
    calls.push(init.method + " " + url);
    if (url === "https://oauth2.googleapis.com/token") {
      expect((init.body as URLSearchParams).get("code_verifier")).toBeTruthy();
      return Response.json({ access_token: "sample" });
    }
    expect((init.headers as Record<string, string>).Authorization).toBe(
      "Bearer sample",
    );
    if (url.endsWith("/sessions"))
      return Response.json({
        id: "pick",
        pickerUri: "https://photos.google.com/picker/123",
        pollingConfig: { pollInterval: "5s", timeoutIn: "90s" },
      });
    if (init.method === "DELETE") return Response.json({});
    if (url.endsWith("/sessions/pick"))
      return Response.json({ mediaItemsSet: true });
    if (url.includes("pageToken=second"))
      return Response.json({ mediaItems: [video] });
    if (url.includes("mediaItems?"))
      return Response.json({ mediaItems: [photo], nextPageToken: "second" });
    if (url === cdn + "movie=dv")
      return new Response("video", {
        headers: { "Content-Type": "video/mp4" },
      });
    if (url === cdn + "pic=d")
      return new Response("photo", {
        headers: { "Content-Type": "image/jpeg" },
      });
    throw Error("Unexpected call");
  });
  vi.stubGlobal("fetch", mock);
  const { cb, status } = await start();
  const r = await cb("code=local");
  expect(r.headers.get("location")).toBe(
    "https://photos.google.com/picker/123/autoclose",
  );
  expect((await cb("code=again")).status).toBe(400);
  expect(await status()).toMatchObject({ authorizing: false });
  expect(calls.length).toBe(2);
  const now = Date.now();
  vi.spyOn(Date, "now").mockReturnValue(now + 5200);
  expect(JSON.stringify(await status())).not.toContain("sample");
  await vi.waitFor(() => expect(calls.at(-1)).toContain("DELETE "), {
    timeout: 3000,
  });
  const done = await status();
  expect(done).toMatchObject({ photos: true, count: 2 });
  const { sources } = await import("../src/server/jobs/db");
  const entry = sources().folders.find((x) => x.id === done.folderId)!;
  const dir = join(inputs, entry.label);
  expect(entry.fromGoogle).toBe(true);
  expect(done.album).toEqual({ photos: 1, videos: 1, seconds: 4.5 });
  expect(readdirSync(dir)).toEqual([
    ".heirloom-google-photos",
    "001.mp4",
    "002.jpg",
  ]);
  expect(readFileSync(join(dir, "001.mp4"), "utf8")).toBe("video");
  expect(readFileSync(join(dir, "002.jpg"), "utf8")).toBe("photo");
});
test.each(["processing", "cancel", "unsupported", "empty", "limit", "expired"])(
  "limpia el lote al fallar o cancelar · %s",
  async (problem) => {
    const before = readdirSync(inputs),
      controller = new AbortController();
    const items =
      problem === "limit"
        ? Array(31).fill(video)
        : [
            photo,
            {
              ...video,
              createTime: "2026-03-01T00:00:00Z",
              mediaFile: {
                ...video.mediaFile,
                mediaFileMetadata: {
                  videoMetadata: {
                    processingStatus:
                      problem === "processing" ? "PROCESSING" : "READY",
                  },
                },
              },
            },
          ];
    const mock = vi.fn(async (url: string) => {
      if (url.includes("/mediaItems?"))
        return Response.json({ mediaItems: items });
      if (url.endsWith("pic=d"))
        return new Response("one", {
          headers: { "Content-Type": "image/jpeg" },
        });
      if (problem === "cancel") controller.abort();
      if (problem === "expired") return new Response("", { status: 401 });
      return new Response(problem === "empty" ? "" : "bytes", {
        headers: {
          "Content-Type":
            problem === "unsupported" ? "text/plain" : "video/mp4",
        },
      });
    });
    vi.stubGlobal("fetch", mock);
    await expect(
      picker.importSelection("s", "test", controller.signal, () => {}),
    ).rejects.toThrow();
    expect(readdirSync(inputs)).toEqual(before);
    if (problem === "processing") expect(mock).toHaveBeenCalledTimes(2);
    if (problem === "limit") expect(mock).toHaveBeenCalledTimes(1);
  },
);

test("escritorio usa puerto efímero real, PKCE y ticket de un solo uso en el navegador original", async () => {
  vi.stubEnv("GOOGLE_PHOTOS_CLIENT_TYPE", "installed");
  let cookie = "",
    id = "";
  try {
    const first = await request("start");
    cookie = first.headers.get("set-cookie")!.split(";")[0];
    const data = await first.json();
    id = data.id;
    const params = new URL(data.url).searchParams;
    const uri = params.get("redirect_uri")!;
    expect(uri).toMatch(/^http:\/\/127\.0\.0\.1:\d+\/$/);
    expect(params.get("response_type")).toBe("code");
    expect(params.get("access_type")).toBe("online");
    expect((await (await request("status", id)).json()).error).toMatch(
      /caducó/,
    );
    // Never contact Google. Exercise the ephemeral HTTP server itself.
    const back = await fetch(uri + "?state=" + id + "&code=desktop-code", {
      redirect: "manual",
    });
    expect(back.status).toBe(303);
    const next = back.headers.get("location")!;
    expect(next).toContain(base + "?state=" + id);
    expect(next).not.toContain("desktop-code");
    expect(new URL(next).searchParams.get("ticket")).toBeTruthy();
    const cb = () =>
      handlers.callback(new Request(next, { headers: { cookie } }));
    const transport = vi.fn(async (url: string, init: RequestInit) => {
      if (url === "https://oauth2.googleapis.com/token") {
        const form = init.body as URLSearchParams;
        expect(form.get("code")).toBe("desktop-code");
        expect(form.get("redirect_uri")).toBe(uri);
        expect(form.get("client_secret")).toBe("test-only");
        const { createHash } = await import("node:crypto");
        expect(
          createHash("sha256")
            .update(form.get("code_verifier")!)
            .digest("base64url"),
        ).toBe(params.get("code_challenge"));
        return Response.json({
          access_token: "local-fake",
          scope: params.get("scope"),
        });
      }
      if (init.method === "DELETE") return Response.json({});
      return Response.json({
        id: "pick",
        pickerUri: "https://photos.google.com/picker/sample",
      });
    });
    vi.stubGlobal("fetch", transport);
    expect((await handlers.callback(new Request(next))).status).toBe(400);
    expect(
      (
        await handlers.callback(
          new Request(base + "?state=" + id + "&code=ignored", {
            headers: { cookie },
          }),
        )
      ).status,
    ).toBe(400);
    expect(transport).not.toHaveBeenCalled();
    expect((await cb()).headers.get("location")).toBe(
      "https://photos.google.com/picker/sample/autoclose",
    );
    expect((await cb()).status).toBe(400);
    expect(transport).toHaveBeenCalledTimes(2);
    expect(
      await (await request("cancel", id, undefined, cookie)).json(),
    ).toEqual({ cancelled: true });
    expect(transport).toHaveBeenCalledTimes(3);
  } finally {
    if (id) await request("cancel", id, undefined, cookie);
    vi.stubEnv("GOOGLE_PHOTOS_CLIENT_TYPE", "web");
  }
});

test("cancelar antes de conceder cierra el puerto de escritorio", async () => {
  vi.stubEnv("GOOGLE_PHOTOS_CLIENT_TYPE", "installed");
  try {
    const response = await request("start");
    const cookie = response.headers.get("set-cookie")!.split(";")[0];
    const { id, url } = await response.json();
    const uri = new URL(url).searchParams.get("redirect_uri")!;
    expect(
      await (await request("cancel", id, undefined, cookie)).json(),
    ).toEqual({ cancelled: true });
    await expect(
      fetch(uri, { signal: AbortSignal.timeout(1500) }),
    ).rejects.toThrow();
  } finally {
    vi.stubEnv("GOOGLE_PHOTOS_CLIENT_TYPE", "web");
  }
});

test("Fotos no inicia Gemini y exige uso limitado incluso si se renombra la selección", async () => {
  const { command, sources, get } = await import("../src/server/jobs/db");
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const dir = join(inputs, "Cambio de nombre");
  mkdirSync(dir);
  writeFileSync(join(dir, ".heirloom-google-photos"), "");
  const { folders, music } = sources();
  const album = folders.find((x) => x.label === "Cambio de nombre")!;
  expect(album.fromGoogle).toBe(true);
  const transport = vi.fn();
  vi.stubGlobal("fetch", transport);
  vi.stubEnv("GOOGLE_GENERATIVE_AI_API_KEY", "simulated");
  const create = {
    action: "create",
    mode: "automatic",
    commandId: "google",
    name: "Ensayo",
    folderId: album.id,
    musicId: music[0].id,
    targetFrames: 90,
  };
  expect(() => command(create)).toThrow(/autorización/);
  expect(() => command({ ...create, consent: true })).toThrow(
    /sin entrenamiento/,
  );
  expect(
    get(command({ ...create, consent: true, limitedUse: true }).projectId)
      .limitedUse,
  ).toBe(true);
  expect(
    get(command({ ...create, mode: "manual", commandId: "manual" }).projectId)
      .consent,
  ).toBe(false);
  expect(transport).not.toHaveBeenCalled();
});
