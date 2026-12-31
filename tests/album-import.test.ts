import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

const sandbox = mkdtempSync(join(tmpdir(), "heirloom-album-"));
const root = join(sandbox, "imports");
let receive: typeof import("../src/server/functions/import.server").receive;
beforeAll(async () => {
  vi.stubEnv("IMPORT_ROOT", root);
  vi.stubEnv("WORKSPACE_ROOT", join(sandbox, "workspace"));
  ({ receive } = await import("../src/server/functions/import.server"));
});
afterAll(() => {
  vi.unstubAllEnvs();
  rmSync(sandbox, { force: true, recursive: true });
});
function upload(photos: number, videos: number, withTrack = false) {
  const data = new FormData();
  for (let i = 0; i < videos + photos; i++) {
    const ext = i < videos ? "mov" : "jpg";
    data.append("media", new Blob(["item " + i]), "detalle." + ext);
  }
  if (withTrack) data.append("media", new Blob(["audio"]), "ambiente.wav");
  return receive(
    new Request("http://127.0.0.1:3000/api/import", {
      method: "POST",
      body: data,
      headers: { "X-Heirloom-Import": "1" },
    }),
  );
}

test("200 fotos, 30 vídeos y una pista conservan orden y bytes incluso con nombres repetidos", async () => {
  const response = await upload(200, 30, true);
  expect(response.status).toBe(200);
  expect(await response.json()).toMatchObject({
    photos: true,
    folderId: expect.any(String),
    musicId: expect.any(String),
  });
  const entries = readdirSync(root);
  const folder = join(
    root,
    entries.find((f) => !f.endsWith(".wav"))!,
  );
  const media = readdirSync(folder).sort();
  expect(media).toHaveLength(230);
  expect(media.filter((f) => f.endsWith(".mov"))).toHaveLength(30);
  expect(media.map((f) => readFileSync(join(folder, f), "utf8"))).toEqual(
    Array.from({ length: 230 }, (_, i) => "item " + i),
  );
  expect(
    readFileSync(
      join(
        root,
        entries.find((f) => f.endsWith(".wav"))!,
      ),
      "utf8",
    ),
  ).toBe("audio");
});

test("ni una selección excesiva ni una pista sobrante dejan copias parciales", async () => {
  const before = readdirSync(root);
  for (const [photos, videos] of [
    [201, 30],
    [0, 31],
  ]) {
    expect((await upload(photos, videos, true)).status).toBe(400);
    expect(readdirSync(root)).toEqual(before);
  }
});
