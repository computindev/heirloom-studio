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
) {
  return handlers.photos(
    new Request(base, {
      method: "POST",
      headers: {
        origin,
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
  const status = async () => (await request("status", data.id)).json();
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
  expect(readdirSync(dir)).toEqual(["001.mp4", "002.jpg"]);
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
