import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  copyFileSync,
  writeFileSync,
  rmSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";
import { momentUrl } from "../src/clip-search";
import { capturePassage } from "./passage-capture";
import { compile, hash } from "../src/server/editorial/bounds";
import { captionProject } from "./caption-project";
import { mixIdentity } from "../src/server/render/identity";
import { readStore, writeStore } from "../src/server/editorial/year-store";
import { editingDigest } from "../src/server/media/editing-files";
import { emptyNotes } from "../src/server/editorial/years";

const privateWords =
  "Esta frase privada tiene café anturio y palabras reservadas";
const privateNote = "Celebración de Índigo";

function streamFrames(bytes: Buffer) {
  return JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-count_frames",
        "-show_entries",
        "stream=codec_type,nb_read_frames",
        "-of",
        "json",
        "-i",
        "pipe:0",
      ],
      { input: bytes, encoding: "utf8" },
    ),
  ).streams;
}

function seedProjects() {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  mkdirSync(root, { recursive: true });
  const generated = join(root, `finder-${randomUUID()}.mp4`);
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=lime:s=160x90:r=30:d=4,drawbox=color=red:t=fill:enable='lt(n,4)',drawbox=color=blue:t=fill:enable='gte(n,32)'",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc='0.35*sin(2*PI*t*if(lt(n,4*1600),2600,if(lt(n,32*1600),900,4200)))':s=48000:d=4",
    "-threads",
    "1",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    "-pix_fmt",
    "yuv420p",
    generated,
  ]);
  const db = new DatabaseSync(join(root, "jobs.sqlite"));
  try {
    db.exec(
      "PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS projects(id TEXT PRIMARY KEY,data TEXT)",
    );
    const insert = db.prepare(
      "INSERT OR REPLACE INTO projects(id,data) VALUES (?,?)",
    );
    for (const name of ["Álbum de prueba · Lago", "Álbum de prueba · Barrio"]) {
      const lake = name.endsWith("Lago");
      const id = `20200000-0000-4000-8000-00000000000${lake ? 1 : 2}`;
      const clipId = createHash("sha256").update(id).digest("hex");
      const proxyId = `${clipId}.mp4`;
      const keyframe = `${clipId}-1.jpg`;
      const dir = join(root, id, "artifacts");
      mkdirSync(dir, { recursive: true });
      copyFileSync(generated, join(dir, proxyId));
      execFileSync("ffmpeg", [
        "-y",
        "-loglevel",
        "error",
        "-i",
        generated,
        "-frames:v",
        "1",
        "-threads",
        "1",
        join(dir, keyframe),
      ]);
      const project: Project = {
        id,
        name,
        mode: "manual",
        folderId: "test",
        musicId: "walzer-tender",
        targetFrames: 120,
        revision: 1,
        updated: Date.now() + (lake ? 1 : 0),
        run: {
          id: randomUUID(),
          status: "succeeded",
          stage: "Listo",
          progress: 1,
        },
        excluded: [],
        catalog: {
          version: 1,
          projectId: id,
          fps: 30,
          targetFrames: 120,
          clips: [
            {
              clipId,
              sourceHash: clipId,
              hasAudio: true,
              frames: 120,
              proxyId,
              keyframeIds: [keyframe, keyframe, keyframe],
              description: lake
                ? "Paseo en el lago"
                : "Café anturio del barrio",
              transcript: lake
                ? [
                    { text: privateWords, inFrame: 48, outFrame: 78 },
                    { text: "Dos cometas", inFrame: 4, outFrame: 32 },
                    { text: "¡Te quiero!", inFrame: 94, outFrame: 119 },
                  ]
                : [
                    {
                      text: "Mi risa se escucha",
                      inFrame: 30,
                      outFrame: 42,
                    },
                    {
                      text: "en el pasillo",
                      inFrame: 41,
                      outFrame: 53,
                    },
                    { text: "Dos cometas", inFrame: 92, outFrame: 117 },
                  ],
              ...(!lake && {
                reservedVoice: [{ inFrame: 65, outFrame: 90 }],
                moments: [
                  { kind: "abrazo" as const, inFrame: 58, outFrame: 59 },
                ],
              }),
              laughter: lake ? [{ inFrame: 72, outFrame: 96 }] : null,
              voice: null,
              emotionScore: null,
              visualQuality: null,
            },
          ],
        },
      };
      insert.run(id, JSON.stringify(project));
      writeStore(root, (notebook) =>
        notebook
          .prepare(
            "INSERT OR REPLACE INTO memories(project,revision,data) VALUES (?,?,?)",
          )
          .run(
            id,
            1,
            JSON.stringify({
              ...emptyNotes,
              entries: [
                {
                  sourceHash: clipId,
                  year: 1998,
                  event: lake ? privateNote : "Topacio sintético",
                  evidence: "Nota sintética",
                },
              ],
            }),
          ),
      );
    }
  } finally {
    db.close();
  }
}

test.beforeAll(seedProjects);
test.beforeEach(async ({ page, baseURL }) => {
  await page.route("**/*", (route) =>
    new URL(route.request().url()).origin === new URL(baseURL!).origin
      ? route.continue()
      : route.abort(),
  );
});
async function searchFor(page: Page, clue: string, notes = false) {
  await page.goto("/");
  await page
    .getByRole("button", { name: "Buscar recuerdos en mis proyectos" })
    .click();
  const form = page.getByRole("search", {
    name: "Buscar en la biblioteca local",
  });
  await form.getByRole("searchbox").fill(clue);
  if (notes)
    await form
      .getByRole("checkbox", { name: /Incluir notas privadas/ })
      .check();
  await form.getByRole("button", { name: "Buscar", exact: true }).click();
  return page.getByRole("list", { name: "Recuerdos encontrados" });
}

test("buscar un recuerdo en privado y escuchar su instante en Clips", async ({
  page,
}, testInfo) => {
  await page.goto("/");
  const toggle = page.getByRole("button", {
    name: "Buscar recuerdos en mis proyectos",
  });
  const search = page.getByRole("search", {
    name: "Buscar en la biblioteca local",
  });
  const query = search.getByRole("searchbox");
  const submit = search.getByRole("button", { name: "Buscar", exact: true });
  const optIn = search.getByRole("checkbox", {
    name: /Incluir notas privadas/,
  });
  const found = page.getByRole("list", { name: "Recuerdos encontrados" });
  await expect(search).toHaveCount(0);
  await toggle.click();
  await expect(submit).toBeDisabled();
  await expect(optIn).not.toBeChecked();
  await query.fill("…?");
  await expect(submit).toBeDisabled();
  const privateRequests: string[] = [];
  page.on("request", (request) => {
    if (
      request.method() === "POST" &&
      request.postData()?.includes("includeYearNotes")
    )
      privateRequests.push(request.url());
  });
  await query.fill("cafe anturio");
  await expect(found).toHaveCount(0);
  expect(privateRequests).toEqual([]);
  const reply = page.waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      !!response.request().postData()?.includes("includeYearNotes"),
  );
  await query.press("Enter");
  const matches = await reply;
  expect(matches.headers()["cache-control"]).toContain("no-store");
  expect(new URL(matches.url()).search).not.toContain("cafe");
  expect(await matches.text()).not.toMatch(
    /privada tiene|Paseo en el lago|Café anturio del barrio/,
  );
  await expect(found.getByRole("listitem")).toHaveCount(2);
  await expect(found).toContainText("Frase transcrita");
  await expect(found).toContainText("Descripción del clip");
  await expect(found).not.toContainText(privateWords);
  expect(privateRequests).toHaveLength(1);
  const denied = await page.request.post(matches.url(), {
    headers: {
      ...matches.request().headers(),
      origin: "http://example.invalid",
      "sec-fetch-site": "cross-site",
    },
    data: matches.request().postDataBuffer()!,
  });
  expect(denied.ok()).toBe(false);
  expect(await denied.text()).not.toContain("Álbum de prueba");

  await query.fill("Indigo en 1998 con risas");
  await submit.click();
  await expect(page.getByText(/No encontramos coincidencias/)).toBeVisible();
  await optIn.check();
  await expect(found).toHaveCount(0);
  await expect(page.getByText(/No encontramos coincidencias/)).toHaveCount(0);
  await submit.click();
  await expect(found.getByRole("listitem")).toHaveCount(1);
  await expect(found).toContainText("Risa detectada · Nota privada de año");
  await expect(found).not.toContainText(privateNote);
  await expect(found).not.toContainText("1998");
  await expect(found).toContainText("0:02,40");
  await page.setViewportSize({ width: 375, height: 814 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await testInfo.attach("finder-mobile", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  await found.getByRole("button", { name: /Escuchar en Clips/ }).click();
  await expect(page).toHaveURL(/\/projects\/[^/?]+\/catalog$/);
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toMatch(
    /Indigo|1998|inFrame|clipId/i,
  );
  const player = page.getByRole("dialog");
  await expect(player).toBeVisible();
  await expect(
    player.getByRole("heading", { name: "Paseo en el lago" }),
  ).toBeVisible();
  const video = player.locator("video");
  await expect(video).toHaveAttribute("src", /^blob:/);
  await expect(player.getByRole("status")).toContainText("2,40 s – 3,20 s");
  await expect(video).toBeFocused({ timeout: 2200 });
  if (await video.evaluate((element: HTMLVideoElement) => element.paused))
    await player.getByRole("button", { name: "Repetir" }).click();
  await expect
    .poll(() =>
      video.evaluate((element: HTMLVideoElement) => [
        element.paused,
        element.muted,
      ]),
    )
    .toEqual([false, false]);
  await expect(player.getByText(/Fin del momento/)).toBeVisible();
  expect(
    await video.evaluate((element: HTMLVideoElement) => element.currentTime),
  ).toBeCloseTo(0.8, 1);
  expect(
    await video.evaluate((element: HTMLVideoElement) => element.paused),
  ).toBe(true);
  await testInfo.attach("finder-playback", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  await page.keyboard.press("Escape");
  await expect(player).toHaveCount(0);
  await expect(
    page.getByRole("searchbox", { name: "Buscar en descripciones y frases" }),
  ).toBeFocused({ timeout: 2200 });
  await page.goBack();
  await expect(page).toHaveURL(/\/$/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(optIn).not.toBeChecked();
  await expect(query).toHaveValue("");
});

for (const clue of ["abrazo", "barrio", "topacio"]) {
  test(
    "la vista previa protegida espera una decisión en Clips · " + clue,
    async ({ page }) => {
      type MediaEvent = { type: string; src: string };
      const events: MediaEvent[] = [];
      await page.exposeFunction("recordPreviewEvent", (event: MediaEvent) => {
        events.push(event);
      });
      await page.addInitScript(() => {
        const previewWindow = window as typeof window & {
          recordPreviewEvent(event: MediaEvent): void;
        };
        const play = HTMLMediaElement.prototype.play;
        HTMLMediaElement.prototype.play = function () {
          previewWindow.recordPreviewEvent({
            type: "request",
            src: this.currentSrc || this.src,
          });
          return play.call(this);
        };
        for (const type of ["play", "playing", "seeking"]) {
          document.addEventListener(
            type,
            ({ target }) => {
              if (!(target instanceof HTMLVideoElement)) return;
              if (type === "seeking" && target.paused) return;
              if (type === "playing" && (target.muted || !target.volume))
                return;
              previewWindow.recordPreviewEvent({
                type,
                src: target.currentSrc,
              });
            },
            true,
          );
        }
      });
      const found = await searchFor(page, clue, clue === "topacio");
      const picture = page.waitForResponse((resp) =>
        new URL(resp.url()).searchParams.has("still"),
      );
      await found.getByRole("button", { name: /en Clips/ }).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "Café anturio del barrio" }),
      ).toBeVisible();
      expect(streamFrames(await (await picture).body())).toEqual([
        { codec_type: "video", nb_read_frames: "1" },
      ]);
      const video = dialog.locator("video");
      await expect(dialog.getByText(/audio reservado/i)).toBeVisible();
      await expect(video).toHaveAttribute("src", /^blob:/);
      await expect
        .poll(() =>
          video.evaluate(
            (v: HTMLVideoElement) => !v.seeking && v.readyState >= 2,
          ),
        )
        .toBe(true);
      const still = await video.evaluate((v: HTMLVideoElement) => [
        v.paused,
        v.currentTime,
        v.duration,
      ]);
      expect(still[0]).toBe(true);
      expect(still[1]).toBe(0);
      // A one-frame fragmented video can expose its only timestamp as 0.
      expect(still[2]).toBeLessThanOrEqual(1 / 30 + 0.001);
      const pixel = await video.evaluate((v: HTMLVideoElement) => {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 1;
        const ctx = canvas.getContext("2d")!;
        ctx.drawImage(v, 0, 0, 1, 1);
        return Array.from(ctx.getImageData(0, 0, 1, 1).data);
      });
      expect(pixel[clue === "abrazo" ? 2 : 0]).toBeGreaterThan(220);
      await expect(video).toHaveJSProperty("controls", false);
      expect(events).toEqual([]);
      if (clue === "abrazo") {
        const stillUrl = new URL((await picture).url());
        const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
        const db = new DatabaseSync(join(root, "jobs.sqlite"), {
          readOnly: true,
        });
        try {
          const p: Project = JSON.parse(
            String(
              db
                .prepare("SELECT data FROM projects WHERE id=?")
                .get("20200000-0000-4000-8000-000000000002")!.data,
            ),
          );
          const clip = p.catalog!.clips[0],
            path = momentUrl(stillUrl.pathname, clip.clipId, 58, 59);
          const denied = await page.request.get(path, {
            headers: { "X-Heirloom-Selection": hash([path, hash(clip)]) },
          });
          expect(denied.status()).toBe(404);
          expect((await denied.body()).length).toBe(0);
        } finally {
          db.close();
        }
      }
      await dialog
        .getByRole("button", { name: /Reproducir con audio/ })
        .click();
      const timed = clue === "abrazo";
      const expectedSource = timed ? /^blob:/ : /0002\/[^/]+\.mp4\?continuous=/;
      await expect(video).toHaveAttribute("src", expectedSource);
      await expect(video).toBeFocused({ timeout: 2400 });
      await expect
        .poll(() => events.some((e) => e.type === "playing"))
        .toBe(true);
      const source = await video.evaluate((v: HTMLVideoElement) => v.src);
      await expect
        .poll(() => events)
        .toContainEqual({ type: "playing", src: source });
      await expect(video).toHaveJSProperty("paused", true);
      expect(
        await video.evaluate((v: HTMLVideoElement) => v.currentTime),
      ).toBeCloseTo(timed ? 46 / 30 : 4, 1);
      expect([...new Set(events.map((event) => event.src))]).toEqual([source]);
      // Buffering may emit another playing event without a new play request.
      expect(
        events.map((e) => e.type).filter((type) => type !== "playing"),
      ).toEqual(["request", "play"]);
    },
  );
}

test("escucha dos resultados en su origen sin repetir la búsqueda", async ({
  page,
}) => {
  const found = await searchFor(page, "Dos cometas");
  await expect(found.getByRole("listitem")).toHaveCount(2);
  const first = found.getByRole("listitem").filter({ hasText: "Lago" });
  await first.getByRole("button", { name: /aquí/ }).click({ timeout: 2000 });
  const preview = page.getByRole("region", {
    name: "Vista previa del recuerdo",
  });
  const video = preview.locator("video");
  await expect(preview).toContainText("Lago");
  await expect(video).toHaveAttribute("src", /^blob:/);
  const firstUrl = await video.getAttribute("src");
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
  await expect(preview.getByText(/Fin del momento/)).toBeVisible();
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(28 / 30, 1);
  await found
    .getByRole("listitem")
    .filter({ hasText: "Barrio" })
    .getByRole("button", { name: /aquí/ })
    .click();
  await expect(preview).toContainText("Barrio");
  await expect(video).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
  expect(await video.getAttribute("src")).not.toBe(firstUrl);
  await expect(preview.getByText(/Fin del momento/)).toBeVisible();
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(25 / 30, 1);
  await page.getByRole("button", { name: "Cerrar vista previa" }).click();
  await expect(found.getByRole("listitem")).toHaveCount(2);
  const privateState = await page.evaluate(() =>
    JSON.stringify([
      location.href,
      history.state,
      localStorage,
      sessionStorage,
    ]),
  );
  expect(privateState).not.toMatch(/Dos cometas|inFrame|includeYearNotes/i);
  await page.reload();
  await expect(preview).toHaveCount(0);
  await expect(found).toHaveCount(0);
});

test("avisa cuando la copia de reproducción desaparece", async ({ page }) => {
  const found = await searchFor(page, "Mi risa se escucha en el pasillo");
  await expect(found).toContainText("0:01,00");
  const id = "20200000-0000-4000-8000-000000000002";
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const file = join(
    root,
    id,
    "artifacts",
    createHash("sha256").update(id).digest("hex") + ".mp4",
  );
  renameSync(file, file + ".held");
  try {
    await found.getByRole("button", { name: /en Clips/ }).click();
    await expect(page.getByRole("dialog")).toContainText(
      /Este momento ya no está disponible/,
    );
  } finally {
    renameSync(file + ".held", file);
  }
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("button", { name: "Reintentar fragmento" }).click();
  await expect(dialog.getByRole("status")).toContainText("Fin del momento");
});

test("la frase con risa reproduce las palabras en el segundo uno", async ({
  page,
}) => {
  const fullRequests: string[] = [];
  page.on("request", (req) => {
    const u = new URL(req.url());
    if (
      u.pathname.includes("0002/") &&
      u.pathname.endsWith(".mp4") &&
      !u.searchParams.has("moment")
    )
      fullRequests.push(req.url());
  });
  const found = await searchFor(page, "Mi risa se escucha en el pasillo");
  await expect(found).toContainText("Frase transcrita");
  await found.getByRole("button", { name: /Escuchar en Clips/ }).click();
  const dialog = page.getByRole("dialog");
  const video = dialog.locator("video");
  await expect(video).toHaveAttribute("src", /^blob:/);
  await expect
    .poll(() =>
      video.evaluate(
        (v: HTMLVideoElement) =>
          !v.muted &&
          !v.paused &&
          v.currentTime >= 0 &&
          v.currentTime < 23 / 30,
      ),
    )
    .toBe(true);
  await expect(dialog.getByText(/Fin del momento/)).toBeVisible();
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(23 / 30, 1);
  await dialog.getByRole("button", { name: "Seguir con el clip" }).click();
  await expect(
    dialog.getByText(/Este clip contiene audio reservado/),
  ).toBeVisible();
  await expect(video).toHaveAttribute("src", /^blob:/);
  await expect(video).toHaveJSProperty("controls", false);
  expect(fullRequests).toEqual([]);
  await dialog.getByRole("button", { name: "Reproducir con audio" }).click();
  await expect(video).toHaveAttribute("src", /0002\/[^/]+\.mp4\?continuous=/);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(53 / 30);
  await expect(dialog.getByRole("status")).toContainText("Clip completo");
  await dialog.getByRole("button", { name: "Repetir" }).click();
  await expect(video).toHaveAttribute("src", /^blob:/);
  await expect(dialog.getByRole("status")).toContainText("Fin del momento");
  await dialog.getByRole("button", { name: "Seguir con el clip" }).click();
  await expect(
    dialog.getByRole("button", { name: "Reproducir con audio" }),
  ).toBeEnabled();
  await expect(video).toHaveJSProperty("paused", true);
});

test("busca una frase entre dos líneas en un proyecto fuera del límite", async ({
  page,
}, testInfo) => {
  const id = "20200000-0000-4000-8000-000000000002";
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(root, "jobs.sqlite"));
  db.exec("PRAGMA busy_timeout=5000");
  const saved = String(
    db.prepare("SELECT data FROM projects WHERE id=?").get(id)!.data,
  );
  const old: Project = JSON.parse(saved);
  const duplicateName = "Álbum de prueba · Pasillo";
  const renamed = JSON.stringify({ ...old, name: duplicateName });
  const remove = db.prepare("DELETE FROM projects WHERE id=?");
  const recentIds = Array.from({ length: 4 }, () => randomUUID());
  const clip = old.catalog!.clips[0];
  const insert = db.prepare("INSERT INTO projects(id,data) VALUES (?,?)");
  try {
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(renamed, id);
    for (const [index, recentId] of recentIds.entries()) {
      insert.run(
        recentId,
        JSON.stringify({
          ...old,
          id: recentId,
          name: duplicateName,
          updated: old.updated + 86_400_000 * (Math.floor(index / 2) + 1),
          catalog: {
            ...old.catalog,
            projectId: recentId,
            clips: Array.from({ length: 1_150 }, (_, n) => ({
              ...clip,
              clipId: String(n),
              description: "",
              transcript: null,
              reservedVoice: undefined,
              moments: undefined,
            })),
          },
        }),
      );
    }
    await page.setViewportSize({ width: 375, height: 814 });
    const sentence = "Mi risa se escucha en el pasillo";
    const found = await searchFor(page, sentence);
    await expect(page.getByRole("status")).toContainText(
      "No encontramos coincidencias",
    );
    await expect(page.getByRole("status")).toContainText(
      "una parte de los proyectos recientes",
    );
    await expect(found).toHaveCount(0);
    const search = page.getByRole("search", {
      name: "Buscar en la biblioteca local",
    });
    const scope = search.getByRole("combobox", {
      name: "Buscar en",
      exact: true,
    });
    const submit = search.getByRole("button", { name: "Buscar", exact: true });
    await expect(scope).toHaveValue("", { timeout: 3_000 });
    const options = scope.locator("option").filter({ hasText: duplicateName });
    expect(new Set(await options.allTextContents()).size).toBe(5);
    await scope.selectOption(id);
    await expect(search.getByRole("searchbox")).toHaveValue(sentence);
    await expect(
      search.getByRole("checkbox", { name: /Incluir notas privadas/ }),
    ).not.toBeChecked();
    const reply = page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        !!response.request().postData()?.includes(id),
    );
    await submit.click();
    const response = await reply;
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(new URL(response.url()).search).toBe("");
    expect(await response.text()).not.toMatch(
      /Mi risa se escucha|en el pasillo/,
    );
    await expect(found.getByRole("listitem")).toHaveCount(1);
    await expect(found).toContainText("Frase transcrita");
    await expect(found).toContainText("0:01,00");

    // Let the positive response arrive after the owner changes the project.
    let release!: () => void;
    let fetched!: () => void;
    let completed!: () => void;
    const fetchedOld = new Promise<void>((resolve) => (fetched = resolve));
    const delay = new Promise<void>((resolve) => (release = resolve));
    const completedOld = new Promise<void>((resolve) => (completed = resolve));
    await page.route(response.url(), async (route) => {
      if (!route.request().postData()?.includes(id)) return route.continue();
      const oldResponse = await route.fetch();
      fetched();
      await delay;
      await route.fulfill({ response: oldResponse }).catch(() => {});
      completed();
    });
    await submit.click();
    await fetchedOld;
    await scope.selectOption(recentIds[0]);
    await expect(found).toHaveCount(0);
    await submit.click();
    await expect(page.getByRole("status")).toContainText(
      "No encontramos coincidencias",
    );
    release();
    await completedOld;
    await expect(found).toHaveCount(0);
    await page.unroute(response.url());

    // Removing the recent fixtures puts "Dos cometas" from the lake project
    // inside the library-wide scan. The removed scope stays unavailable.
    for (const recentId of recentIds) remove.run(recentId);
    await scope.selectOption(id);
    remove.run(id);
    await search.getByRole("searchbox").fill("Dos cometas");
    await submit.click();
    await expect(scope).toHaveValue(id);
    await expect(page.getByRole("alert")).toContainText(
      "Este proyecto ya no tiene clips disponibles para la búsqueda.",
    );
    await expect(found).toHaveCount(0);

    insert.run(id, renamed);
    await search.getByRole("searchbox").fill(sentence);
    await submit.click();
    await expect(found.getByRole("listitem")).toHaveCount(1);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    await testInfo.attach("finder-scope-mobile", {
      body: await page.screenshot(),
      contentType: "image/png",
    });

    await found.getByRole("button", { name: /Escuchar en Clips/ }).click();
    await expect(page).toHaveURL("/projects/" + id + "/catalog");
    expect(
      await page.evaluate(() => JSON.stringify(history.state)),
    ).not.toMatch(/pasillo|inFrame|outFrame|clipId/i);
    const dialog = page.getByRole("dialog");
    await expect(dialog.locator("video")).toHaveAttribute("src", /^blob:/);
    await expect(dialog.getByRole("status")).toContainText("1,00 s – 1,77 s");
  } finally {
    db.prepare("INSERT OR REPLACE INTO projects(id,data) VALUES (?,?)").run(
      id,
      saved,
    );
    for (const recentId of recentIds) remove.run(recentId);
    db.close();
  }
});

test("ofrece un proyecto aunque haya más de 48 catálogos recientes", async ({
  page,
}) => {
  const oldId = "20200000-0000-4000-8000-000000000002";
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(root, "jobs.sqlite"));
  db.exec("PRAGMA busy_timeout=5000");
  const old: Project = JSON.parse(
    String(db.prepare("SELECT data FROM projects WHERE id=?").get(oldId)!.data),
  );
  const ids = Array.from({ length: 48 }, () => randomUUID());
  const insert = db.prepare("INSERT INTO projects(id,data) VALUES (?,?)");
  const clip = {
    ...old.catalog!.clips[0],
    description: "",
    transcript: null,
    moments: undefined,
  };
  try {
    for (const id of ids)
      insert.run(
        id,
        JSON.stringify({
          ...old,
          id,
          name: "Catálogo reciente",
          updated: old.updated + 60_000,
          catalog: { ...old.catalog, projectId: id, clips: [clip] },
        }),
      );
    const found = await searchFor(page, "Mi risa se escucha en el pasillo");
    await expect(page.getByRole("status")).toContainText(
      "una parte de los proyectos recientes",
    );
    await expect(found).toHaveCount(0);
    const search = page.getByRole("search", {
      name: "Buscar en la biblioteca local",
    });
    await search
      .getByRole("combobox", { name: "Buscar en" })
      .selectOption(oldId);
    await search.getByRole("button", { name: "Buscar", exact: true }).click();
    await expect(found.getByRole("listitem")).toHaveCount(1);
    await expect(found).toContainText("Frase transcrita");
    await expect(page.getByRole("status")).toHaveText("1 coincidencia");
  } finally {
    const remove = db.prepare("DELETE FROM projects WHERE id=?");
    for (const id of ids) remove.run(id);
    db.close();
  }
});

test("te quiero sin comillas recupera la frase", async ({ page }) => {
  const found = await searchFor(page, "te quiero");
  await expect(found.getByRole("listitem")).toHaveCount(1);
  await expect(found).toContainText("Frase transcrita");
  await expect(found).toContainText("0:03,13");
  await expect(
    found.getByRole("button", { name: /Escuchar en Clips/ }),
  ).toBeVisible();
});

test("un resultado protegido solo ofrece la escucha en Clips", async ({
  page,
}) => {
  const found = await searchFor(page, "café anturio");
  const protectedRow = found
    .getByRole("listitem")
    .filter({ hasText: "Barrio" });
  await expect(protectedRow).toContainText(/audio reservado/i);
  await expect(protectedRow.getByRole("button", { name: /aquí/ })).toHaveCount(
    0,
  );
  await expect(protectedRow.locator("video")).toHaveCount(0);
  await expect(
    protectedRow.getByRole("button", { name: /Abrir en Clips/ }),
  ).toBeVisible();
});

const lakeId = "20200000-0000-4000-8000-000000000001";
const lakeClip = createHash("sha256").update(lakeId).digest("hex");
const lakeMedia = "/api/media/" + lakeId + "/" + lakeClip + ".mp4";

async function stallExcerpt(page: Page, selector: string) {
  await page.waitForFunction(
    (selector) => {
      const video = document.querySelector<HTMLVideoElement>(selector);
      if (!video || video.paused || video.currentTime < 0.2) return false;
      const until = performance.now() + 1600;
      while (performance.now() < until) {
        /* The audio render thread keeps running. */
      }
      return true;
    },
    selector,
    { timeout: 5000 },
  );
  await expect(page.getByText(/Fin del momento/)).toBeVisible();
  const measure = await page.evaluate(() => window.readPassage());
  await test.info().attach("audio-" + selector, {
    contentType: "application/json",
    body: JSON.stringify(measure),
  });
  expect(measure.amps[7]).toBeLessThan(0.02);
  expect(measure.amps[5]).toBeLessThan(0.02);
  expect(measure.tail).toBeLessThan(0.001);
  return measure;
}

test("un instante no deja oír el marcador siguiente aunque se bloquee la página", async ({
  page,
}) => {
  const found = await searchFor(page, "Dos cometas");
  const lake = found.getByRole("listitem").filter({ hasText: "Lago" });
  await page.evaluate(capturePassage, ".memoryPreview");
  const fullRequests: string[] = [];
  page.on("request", (req) => {
    if (
      new URL(req.url()).pathname === lakeMedia &&
      !new URL(req.url()).searchParams.has("moment")
    )
      fullRequests.push(req.url());
  });
  const reply = page.waitForResponse((resp) =>
    new URL(resp.url()).searchParams.has("moment"),
  );
  await lake.getByRole("button", { name: /aquí/ }).click();
  const bounded = await reply;
  const measure = await stallExcerpt(page, ".memoryPreview video");
  expect(measure.amps[1]).toBeGreaterThan(0.07);
  expect(bounded.headers()["x-heirloom-passage"]).toBe("1");
  expect(bounded.headers()["cache-control"]).toContain("no-store");
  const rgb = execFileSync(
    "ffmpeg",
    [
      "-v",
      "error",
      "-i",
      "pipe:0",
      "-map",
      "0:v",
      "-vf",
      "scale=1:1",
      "-pix_fmt",
      "rgb24",
      "-f",
      "rawvideo",
      "pipe:1",
    ],
    { input: await bounded.body() },
  );
  expect(rgb.length).toBe(28 * 3);
  for (let n = 0; n < rgb.length; n += 3) {
    expect(rgb[n + 1]).toBeGreaterThan(220);
    expect(rgb[n] + rgb[n + 2]).toBeLessThan(30);
  }
  const preview = page.getByRole("region", {
    name: "Vista previa del recuerdo",
  });
  await expect(preview.locator("track")).toHaveCount(0);
  await expect(
    preview.getByRole("button", { name: /Seguir con el clip/ }),
  ).toHaveCount(0);
  await page.evaluate(() => window.resetPassage());
  await preview.getByRole("button", { name: "Repetir" }).click();
  expect(
    (await stallExcerpt(page, ".memoryPreview video")).amps[1],
  ).toBeGreaterThan(0.07);
  expect(fullRequests).toEqual([]);
});

test("Clips repite el WAV acotado, muestra sus subtítulos y continúa desde la fuente al pedirlo", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const wav = join(root, lakeId, "artifacts", lakeClip + ".wav");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc='0.35*sin(2*PI*t*if(lt(n,4*1600),2600,if(lt(n,32*1600),400,4200)))':s=48000:d=4",
    wav,
  ]);
  const inventory = () => {
    const db = new DatabaseSync(join(root, "jobs.sqlite"), { readOnly: true });
    try {
      const dir = join(root, lakeId, "artifacts");
      return [
        db.prepare("SELECT data FROM projects WHERE id=?").get(lakeId)!.data,
        readdirSync(dir)
          .sort()
          .map((file) => [
            file,
            createHash("sha256")
              .update(readFileSync(join(dir, file)))
              .digest("hex"),
          ]),
      ];
    } finally {
      db.close();
    }
  };
  const before = inventory();
  try {
    await page.goto("/projects/" + lakeId + "/catalog");
    await page.evaluate(capturePassage, "dialog");
    const fullRequests: string[] = [];
    page.on("request", (req) => {
      if (
        new URL(req.url()).pathname === lakeMedia &&
        !new URL(req.url()).searchParams.has("moment")
      )
        fullRequests.push(req.url());
    });
    await page.getByRole("button", { name: /Dos cometas ·/ }).click();
    const dialog = page.getByRole("dialog");
    const video = dialog.locator("video");
    const measure = await stallExcerpt(page, "dialog video");
    expect(measure.amps[0]).toBeGreaterThan(0.07);
    expect(measure.amps[1]).toBeLessThan(0.02);
    const bounded = await video.getAttribute("src");
    const lines = await video.evaluate(async (v: HTMLVideoElement) => {
      const track = v.querySelector("track")!;
      const ready = new Promise((resolve) =>
        track.addEventListener("load", resolve, { once: true }),
      );
      track.track.mode = "showing";
      if (track.readyState !== HTMLTrackElement.LOADED) await ready;
      return Array.from(track.track.cues!, (cue) => [
        cue.startTime,
        cue.endTime,
        (cue as VTTCue).text,
      ]);
    });
    expect(lines).toEqual([[0, 0.933, "Dos cometas"]]);
    expect(fullRequests).toEqual([]);
    await page.evaluate(() => {
      document.addEventListener(
        "playing",
        (e) => {
          if (e.target instanceof HTMLVideoElement)
            e.target.dataset.startTime ??= String(e.target.currentTime);
        },
        true,
      );
    });
    await dialog.getByRole("button", { name: "Seguir con el clip" }).click();
    await expect(video).toHaveAttribute("src", /\.mp4\?continuous=/);
    await expect(video).toBeFocused({ timeout: 2200 });
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
      .toBeGreaterThan(32 / 30);
    await expect
      .poll(() => page.evaluate(() => window.readPassage().amps[7]))
      .toBeGreaterThan(0.07);
    expect(fullRequests.length).toBeGreaterThan(0);
    await expect
      .poll(() =>
        video.evaluate((v: HTMLVideoElement) => v.textTracks[0]?.mode),
      )
      .toBe("showing");
    const start = Number(await video.getAttribute("data-start-time"));
    expect(start).toBeGreaterThanOrEqual(32 / 30 - 0.001);
    expect(start).toBeLessThan(32 / 30 + 0.1);
    const full = await video.elementHandle();
    await video.evaluate((v: HTMLVideoElement) => {
      v.volume = 0.5;
      v.muted = true;
      v.playbackRate = 1.25;
    });
    await dialog.getByRole("button", { name: "Repetir" }).click();
    await expect(video).toHaveAttribute("src", /^blob:/);
    expect(await video.getAttribute("src")).not.toBe(bounded);
    expect(await full!.evaluate((v: HTMLVideoElement) => v.paused)).toBe(true);
    expect(
      await video.evaluate((v: HTMLVideoElement) => [
        v.muted,
        v.volume,
        v.playbackRate,
      ]),
    ).toEqual([true, 0.5, 1.25]);
    await video.evaluate((v: HTMLVideoElement) => {
      v.volume = 1;
      v.muted = false;
      v.playbackRate = 1;
    });
    // The output device has already queued part of the deliberately played
    // full clip. Start the next measurement inside the repeated passage.
    await expect
      .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime), {
        intervals: [10],
      })
      .toBeGreaterThan(0.12);
    await page.evaluate(() => window.resetPassage());
    expect((await stallExcerpt(page, "dialog video")).amps[0]).toBeGreaterThan(
      0.07,
    );
    const current = await video.getAttribute("src");
    await dialog.getByRole("button", { name: "Repetir" }).click();
    await expect(video).toHaveJSProperty("paused", false);
    const hidden = await video.evaluate((v: HTMLVideoElement) => {
      v.playbackRate = 2;
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: true,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      const paused = v.paused;
      Reflect.deleteProperty(document, "hidden");
      document.dispatchEvent(new Event("visibilitychange"));
      v.currentTime = 99;
      return { paused, position: v.currentTime };
    });
    expect(hidden.paused).toBe(true);
    expect(hidden.position).toBeCloseTo(28 / 30, 1);
    await expect(video).toHaveJSProperty("paused", true);
    expect(await video.getAttribute("src")).toBe(current);
    expect(inventory()).toEqual(before);
    await page.keyboard.press("Escape");
    expect(
      await page.evaluate(
        (url) =>
          fetch(url!).then(
            () => false,
            () => true,
          ),
        bounded,
      ),
    ).toBe(true);
  } finally {
    unlinkSync(wav);
  }
});

test("una copia completa o una selección anterior nunca sustituye el fragmento", async ({
  page,
}) => {
  const found = await searchFor(page, "Dos cometas");
  const here = (name: string) =>
    found
      .getByRole("listitem")
      .filter({ hasText: name })
      .getByRole("button", { name: /aquí/ });
  const reply = page.waitForResponse((resp) =>
    new URL(resp.url()).searchParams.has("moment"),
  );
  await here("Lago").click();
  const old = await reply;
  await expect(page.getByText(/Fin del momento/)).toBeVisible();
  let attempt = 0;
  await page.route(
    (url) => url.pathname.includes("0002/") && url.searchParams.has("moment"),
    async (route) => {
      if (++attempt === 1) {
        await route.fulfill({
          status: old.status(),
          headers: old.headers(),
          body: await old.body(),
        });
      } else if (attempt === 2) {
        const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
        await route.fulfill({
          contentType: "video/mp4",
          body: readFileSync(
            join(root, lakeId, "artifacts", lakeClip + ".mp4"),
          ),
        });
      } else await route.continue();
    },
  );
  await here("Barrio").click();
  const preview = page.getByRole("region", {
    name: "Vista previa del recuerdo",
  });
  for (let i = 1; i <= 2; i++) {
    await expect(preview.getByRole("alert")).toBeVisible();
    await expect(preview.locator("video")).not.toHaveAttribute("src", /.+/);
    await preview.getByRole("button", { name: "Reintentar fragmento" }).click();
  }
  await expect(preview.getByText(/Fin del momento/)).toBeVisible();
  expect(attempt).toBe(3);
  // An encode that is still in flight as the listener switches results.
  let release!: () => void;
  let fetched!: () => void;
  let completed!: () => void;
  const fetchedOld = new Promise<void>((r) => {
    fetched = r;
  });
  const releasedOld = new Promise<void>((r) => {
    completed = r;
  });
  const delayed = new Promise<void>((r) => {
    release = r;
  });
  await page.route(
    (url) => url.pathname === lakeMedia && url.searchParams.has("moment"),
    async (route) => {
      const response = await route.fetch();
      fetched();
      await delayed;
      await route.fulfill({ response }).catch(() => {});
      completed();
    },
  );
  await here("Lago").click();
  await expect(preview.getByText("Preparando el fragmento…")).toBeVisible();
  await fetchedOld;
  await here("Barrio").click();
  await expect(preview.getByText(/Fin del momento/)).toBeVisible();
  const current = await preview.locator("video").getAttribute("src");
  release();
  await releasedOld;
  await expect(preview).toContainText("Barrio");
  await expect(preview.locator("video")).toHaveAttribute("src", current!);
});

test("una coincidencia caducada no reproduce el clip que la reemplazó", async ({
  page,
}) => {
  const found = await searchFor(page, "Dos cometas");
  await expect(found.getByRole("listitem")).toHaveCount(2);
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  const saved = String(
    db.prepare("SELECT data FROM projects WHERE id=?").get(lakeId)!.data,
  );
  try {
    const changed: Project = JSON.parse(saved);
    const clip = changed.catalog!.clips[0];
    changed.catalog = {
      ...changed.catalog!,
      clips: [
        {
          ...clip,
          transcript: [{ text: "Otra frase", inFrame: 4, outFrame: 32 }],
        },
      ],
    };
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(
      JSON.stringify(changed),
      lakeId,
    );
    const lake = found.getByRole("listitem").filter({ hasText: "Lago" });
    await lake.getByRole("button", { name: /aquí/ }).click();
    const preview = page.getByRole("region", {
      name: "Vista previa del recuerdo",
    });
    await expect(preview.getByRole("alert")).toBeVisible();
    await expect(preview.locator("video")).not.toHaveAttribute("src", /.+/);
    await lake.getByRole("button", { name: /en Clips/ }).click();
    await expect(page.getByRole("dialog").getByRole("alert")).toBeVisible();
    await expect(page.getByRole("dialog").locator("video")).not.toHaveAttribute(
      "src",
      /.+/,
    );
    // A valid audition can also become stale while the owner is listening.
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(saved, lakeId);
    await page.goto("/projects/" + lakeId + "/catalog");
    await page.getByRole("button", { name: /Dos cometas ·/ }).click();
    const dialog = page.getByRole("dialog");
    await expect(dialog.getByText(/Fin del momento/)).toBeVisible();
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(
      JSON.stringify(changed),
      lakeId,
    );
    const response = page.waitForResponse((r) =>
      new URL(r.url()).searchParams.has("continuous"),
    );
    await dialog.getByRole("button", { name: "Seguir con el clip" }).click();
    expect((await response).status()).toBe(404);
    await expect(dialog.getByRole("alert")).toBeVisible();
  } finally {
    db.prepare("UPDATE projects SET data=? WHERE id=?").run(saved, lakeId);
    db.close();
  }
});

test("solo devuelve imágenes para una foto de 1 fps o un clip sin pista declarada", async ({
  page,
  request,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  const base: Project = JSON.parse(
    String(
      db.prepare("SELECT data FROM projects WHERE id=?").get(lakeId)!.data,
    ),
  );
  const id = randomUUID();
  const dir = join(root, id, "artifacts");
  mkdirSync(dir, { recursive: true });
  try {
    const proxy = "c-6.mp4";
    const file = join(dir, proxy);
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=red:s=160x90:r=1:d=4",
      "-c:v",
      "libx264",
      "-threads",
      "1",
      file,
    ]);
    for (const photo of [true, false]) {
      if (!photo)
        copyFileSync(join(root, lakeId, "artifacts", lakeClip + ".mp4"), file);
      const clip = {
        ...base.catalog!.clips[0],
        hasAudio: false,
        proxyId: proxy,
        photo,
        moments: [
          { kind: "abrazo" as const, inFrame: 50, outFrame: 51 },
          { kind: "abrazo" as const, inFrame: 100, outFrame: 101 },
        ],
        transcript: null,
      };
      const p = {
        ...base,
        id,
        catalog: { ...base.catalog!, projectId: id, clips: [clip] },
      };
      db.prepare("INSERT OR REPLACE INTO projects(id,data) VALUES (?,?)").run(
        id,
        JSON.stringify(p),
      );
      const path = "/api/media/" + id + "/" + proxy;
      const fetchMoment = async (from: number, to: number) => {
        const url = momentUrl(path, clip.clipId, from, to);
        return request.get(url, {
          headers: { "X-Heirloom-Selection": hash([url, hash(clip)]) },
        });
      };
      const res = await fetchMoment(100, 101);
      expect(res.status()).toBe(200);
      expect(streamFrames(await res.body())).toEqual([
        { codec_type: "video", nb_read_frames: "35" },
      ]);
      if (photo) {
        await page.goto("/projects/" + id + "/catalog");
        const search = page.getByRole("search", {
          name: "Buscar momentos en los clips",
        });
        await search
          .getByLabel("Momento", { exact: true })
          .selectOption("abrazo");
        await search.getByRole("button", { name: /Clip 1 · Abrazo/ }).click();
        const dialog = page.getByRole("dialog");
        await expect(dialog.getByRole("status")).toHaveText(
          "Fin del momento · 1,17 s – 2,70 s",
        );
        await page.evaluate(() =>
          document.addEventListener(
            "playing",
            (e) => {
              if (e.target instanceof HTMLVideoElement)
                e.target.dataset.startTime = String(e.target.currentTime);
            },
            { once: true, capture: true },
          ),
        );
        await dialog
          .getByRole("button", { name: "Seguir con el clip" })
          .click();
        await expect(dialog.locator("video")).toHaveAttribute(
          "data-start-time",
          /.+/,
        );
        const start = Number(
          await dialog.locator("video").getAttribute("data-start-time"),
        );
        expect(start).toBeGreaterThanOrEqual(81 / 30 - 0.001);
        expect(start).toBeLessThan(81 / 30 + 0.1);
        await page.keyboard.press("Escape");
      }
      for (const [from, to] of [
        [-1, 2],
        [1, 1],
        [1, 121],
      ])
        expect((await fetchMoment(from, to)).status()).toBe(404);
    }
  } finally {
    db.prepare("DELETE FROM projects WHERE id=?").run(id);
    db.close();
  }
});

function pinFinderRecording(root: string, project: Project) {
  const clip = project.catalog!.clips[0];
  const file = (id: string) => join(root, project.id, "artifacts", id);
  const picture = file(clip.clipId + ".mov");
  const sound = file(clip.clipId + ".wav");
  copyFileSync(file(clip.proxyId), picture);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    file(clip.proxyId),
    "-vn",
    "-ar",
    "48000",
    "-ac",
    "2",
    sound,
  ]);
  project.editingDigests = {
    [clip.clipId]: editingDigest(clip, (id) =>
      createHash("sha256")
        .update(readFileSync(file(id)))
        .digest("hex"),
    ),
  };
  return [picture, sound];
}

test("la misma frase en distintos años se escucha por separado y caduca al cambiar el cuaderno", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const id = "20200000-0000-4000-8000-000000000002";
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  const readProject = db.prepare("SELECT data FROM projects WHERE id=?");
  const setProject = db.prepare("UPDATE projects SET data=? WHERE id=?");
  const previous = String(readProject.get(id)!.data);
  const readNote = () =>
    readStore(root, (notes) =>
      notes!
        .prepare("SELECT data,revision FROM memories WHERE project=?")
        .get(id)!,
    );
  const savedNote = readNote();
  const setYear = (data: string) =>
    writeStore(root, (notes) =>
      notes
        .prepare("UPDATE memories SET data=?,revision=? WHERE project=?")
        .run(data, savedNote.revision, id),
    );
  const second: Project = JSON.parse(previous);
  const clip = second.catalog!.clips[0];
  const notebook = JSON.parse(String(savedNote.data));
  const pinned = pinFinderRecording(root, second);
  try {
    // Give the synthetic second original a separate, safe occurrence and a
    // different documented year. The ordinary protected fixtures stay intact.
    second.catalog = {
      ...second.catalog!,
      clips: [
        {
          ...clip,
          reservedVoice: null,
          transcript: [
            { text: "Te", inFrame: 44, outFrame: 54 },
            { text: "quiero", inFrame: 55, outFrame: 88 },
          ],
        },
      ],
    };
    setProject.run(JSON.stringify(second), id);
    notebook.entries[0].year = 2007;
    setYear(JSON.stringify(notebook));
    await page.setViewportSize({ width: 375, height: 814 });
    await page.goto("/");
    const toggle = page.getByRole("button", {
      name: "Buscar recuerdos en mis proyectos",
    });
    await toggle.click();
    const form = page.getByRole("search", {
      name: "Buscar en la biblioteca local",
    });
    const optIn = form.getByRole("checkbox", {
      name: "Escuchar la misma frase en distintos años",
    });
    const query = form.getByRole("searchbox");
    await expect(optIn).not.toBeChecked();
    const submissions: string[] = [];
    page.on("request", (r) => {
      if (r.method() === "POST" && r.postData()?.includes("compareYears"))
        submissions.push(r.url());
    });
    await query.fill("Te quiero");
    await optIn.focus();
    await optIn.press("Space");
    await expect(form.getByText(/muestra el año confirmado/)).toBeVisible();
    expect(submissions).toHaveLength(0);
    const reply = page.waitForResponse(
      (r) => !!r.request().postData()?.includes("compareYears"),
    );
    await query.press("Enter");
    const response = await reply;
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(await response.text()).not.toMatch(
      new RegExp(
        [privateNote, privateWords, "quiero", clip.sourceHash, lakeClip].join(
          "|",
        ),
        "i",
      ),
    );
    const list = page.getByRole("list", { name: "Recuerdos encontrados" });
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await expect(list.getByRole("listitem").first()).toContainText("1998");
    await expect(list.getByRole("listitem").last()).toContainText("2007");
    expect(await page.locator("video").count()).toBe(0);
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    const listen = async (year: number, count: number) => {
      const button = list.getByRole("button", { name: "Escuchar " + year });
      const media = page.waitForResponse(
        (r) =>
          r.url().includes("/api/media/") &&
          new URL(r.url()).searchParams.has("from"),
      );
      await button.focus();
      await button.press("Enter");
      const body = await (await media).body();
      expect(streamFrames(body)).toEqual(
        expect.arrayContaining([
          { codec_type: "video", nb_read_frames: String(count) },
          expect.objectContaining({ codec_type: "audio" }),
        ]),
      );
      await expect(list.locator("video")).toHaveCount(1);
      await expect(list.locator("video")).toHaveAttribute("src", /^blob:/);
      await expect(button).toBeFocused();
    };
    await listen(1998, 25);
    const first = await list.locator("video").elementHandle();
    await listen(2007, 44);
    expect(
      await first!.evaluate(
        (el) => el instanceof HTMLVideoElement && el.paused && !el.isConnected,
      ),
    ).toBe(true);
    expect(readProject.get(id)!.data).toBe(JSON.stringify(second));
    expect(readNote()).toEqual({
      ...savedNote,
      data: JSON.stringify(notebook),
    });
    const editor = await page.context().newPage();
    await editor.route("**/*", (route) =>
      new URL(route.request().url()).origin === new URL(page.url()).origin
        ? route.continue()
        : route.abort(),
    );
    await editor.goto("/projects/" + id + "/catalog");
    await editor.getByText("Recuerdos entre años", { exact: true }).click();
    await editor
      .getByRole("button", { name: "Revisar notas", exact: true })
      .click();
    await editor
      .getByRole("combobox", { name: "Original", exact: true })
      .selectOption(clip.sourceHash);
    const marked = editor.locator(".voiceMark");
    await marked.locator("summary").click();
    await marked.getByLabel("Desde (s)").fill("2");
    await marked.getByLabel("Hasta (s)").fill("3");
    await marked.getByLabel("Palabras que escuché").fill("Te quiero mucho");
    const save = marked.getByRole("button", { name: "Guardar frase" });
    await expect(save).toBeDisabled();
    await marked.getByRole("button", { name: "Oír desde antes" }).click();
    await expect(marked.getByLabel("Desde (s)")).toHaveValue("1.5");
    await expect(save).toBeEnabled();
    await save.click();
    await expect(marked.getByText(/Frase marcada por ti/)).toBeVisible();
    await expect(list).toHaveCount(0);
    await expect(page.locator("video")).toHaveCount(0);
    await expect(page.getByText(/Han cambiado las notas/)).toBeVisible();
    await page.bringToFront();
    const markedReply = page.waitForResponse(
      (r) => !!r.request().postData()?.includes("compareYears"),
    );
    await query.press("Enter");
    expect(await (await markedReply).text()).not.toMatch(/quiero|mucho/i);
    await expect(list.getByText("Frase marcada por ti")).toBeVisible();
    await listen(2007, 45);
    // Simulate another browser profile. The year changes without a studio
    // broadcast. Model a restore at the same revision. Even the unchanged
    // partner must stop offering the old pair.
    const savedPair = readNote();
    const elsewhere = JSON.parse(String(savedPair.data));
    elsewhere.entries[0].exclude = true;
    writeStore(root, (notes) =>
      notes
        .prepare("UPDATE memories SET data=? WHERE project=?")
        .run(JSON.stringify(elsewhere), id),
    );
    const stale = page.waitForResponse((r) =>
      new URL(r.url()).searchParams.has("moment"),
    );
    await list.getByRole("button", { name: "Escuchar 1998" }).click();
    expect((await stale).status()).toBe(404);
    await expect(list).toHaveCount(0);
    await expect(page.getByText(/Vuelve a buscar la frase/)).toBeVisible();
    writeStore(root, (notes) =>
      notes
        .prepare("UPDATE memories SET data=?,revision=? WHERE project=?")
        .run(savedPair.data, savedPair.revision, id),
    );
    await query.press("Enter");
    await expect(list.getByText("Frase marcada por ti")).toBeVisible();
    await editor.bringToFront();
    await editor.getByLabel(/Excluir esta nota de las ideas/).check();
    editor.once("dialog", (d) => d.accept());
    await editor.getByRole("button", { name: "Guardar cambios" }).click();
    await expect(
      editor.getByText("Nota guardada.", { exact: true }),
    ).toBeVisible();
    await editor.close();
    await expect(list).toHaveCount(0);
    await expect(page.locator("video")).toHaveCount(0);
    await expect(page.getByText(/Han cambiado las notas/)).toBeVisible();
    expect(submissions).toHaveLength(3);
    expect(String(readNote().data)).not.toMatch(/mucho/i);
    await query.press("Enter");
    await expect(page.getByText(/al menos dos años confirmados/)).toBeVisible();
    await expect(list).toHaveCount(0);
    await toggle.click();
    await toggle.click();
    await expect(optIn).not.toBeChecked();
    await expect(query).toHaveValue("");
  } finally {
    setProject.run(previous, id);
    setYear(String(savedNote.data));
    for (const file of pinned) unlinkSync(file);
    db.close();
  }
});

test("dos grabaciones marcadas salen con una pausa y dejan de ofrecerse tras retirar una frase", async ({
  page,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  const ids = [1, 2].map((n) => "20200000-0000-4000-8000-00000000000" + n);
  const read = db.prepare("SELECT data FROM projects WHERE id=?");
  const save = db.prepare("UPDATE projects SET data=? WHERE id=?");
  const before = ids.map((id) => String(read.get(id)!.data));
  const background = randomUUID();
  const notes = ids.map(
    (id) =>
      readStore(root, (n) =>
        n!.prepare("SELECT data FROM memories WHERE project=?").get(id)!,
      ).data,
  );
  const update = (i: number, contents: string) =>
    writeStore(root, (n) =>
      n
        .prepare("UPDATE memories SET data=? WHERE project=?")
        .run(contents, ids[i]),
    );
  const tmp: string[] = [];
  try {
    for (const [i, id] of ids.entries()) {
      const p: Project = JSON.parse(before[i]);
      const c = { ...p.catalog!.clips[0], reservedVoice: null };
      p.catalog = { ...p.catalog!, clips: [c] };
      tmp.push(...pinFinderRecording(root, p));
      save.run(JSON.stringify(p), id);
      const notebook = JSON.parse(String(notes[i]));
      notebook.entries[0].year = i ? 2007 : 1998;
      notebook.voiceMarks = [
        {
          sourceHash: c.sourceHash,
          words: "Ya llegó el tren",
          inFrame: i ? 12 : 32,
          outFrame: i ? 42 : 68,
        },
      ];
      update(i, JSON.stringify(notebook));
    }
    await page.setViewportSize({ width: 320, height: 710 });
    await page.goto("/");
    await page
      .getByRole("button", { name: "Buscar recuerdos en mis proyectos" })
      .click();
    const form = page.getByRole("search", {
      name: "Buscar en la biblioteca local",
    });
    const box = form.getByRole("searchbox");
    await box.fill("llegó el tren");
    await form.getByLabel(/Escuchar la misma frase/).check();
    await box.press("Enter");
    const screen = page.getByRole("region", {
      name: "Dos grabaciones, dos años",
    });
    const start = screen.getByRole("button", { name: /Ver juntos/ });
    const player = screen.locator("video");
    const saveMovie = screen.getByRole("button", {
      name: /Descargar estos fragmentos/,
    });
    const keep = screen.getByRole("button", {
      name: "Guardar estos fragmentos en este Mac",
    });
    const shelf = page.getByRole("region", {
      name: "Películas privadas en este Mac",
    });
    await expect(keep).toHaveCount(0);
    await expect(shelf).toHaveCount(0);
    await expect(start).toBeVisible();
    await expect(player).toHaveCount(0);
    const marked = String(read.get(ids[0])!.data);
    const older = JSON.parse(marked);
    delete older.editingDigests;
    save.run(JSON.stringify(older), ids[0]);
    await box.press("Enter");
    await expect(
      page.getByText(/Falta la verificación de origen/),
    ).toBeVisible();
    await expect(start).toHaveCount(0);
    await expect(
      page.getByText("Frase marcada por ti", { exact: true }),
    ).toHaveCount(2);
    save.run(marked, ids[0]);
    await box.press("Enter");
    await expect(start).toBeVisible();
    // A different import finishes while the owner considers the two years.
    const another: Project = JSON.parse(before[0]);
    another.id = background;
    another.updated = Date.now();
    another.catalog = {
      ...another.catalog!,
      projectId: background,
      clips: [
        {
          ...another.catalog!.clips[0],
          clipId: hash(background),
          sourceHash: hash(background),
        },
      ],
    };
    db.prepare("INSERT INTO projects(id,data) VALUES (?,?)").run(
      background,
      JSON.stringify(another),
    );
    const waiting = page.waitForResponse(
      (r) => r.request().postData()?.includes('"first"') ?? false,
    );
    await start.focus();
    await page.keyboard.press("Enter");
    const reviewed = await waiting;
    expect(reviewed.status()).toBe(200);
    expect(reviewed.headers()["cache-control"]).toContain("no-store");
    await expect(player).toHaveAttribute(
      "controlslist",
      "nodownload noremoteplayback",
    );
    await expect(player).toHaveJSProperty("disablePictureInPicture", true);
    await expect(player).toHaveJSProperty("disableRemotePlayback", true);
    expect(reviewed.url()).not.toMatch(/tren|1998|2007/);
    await expect
      .poll(() => player.evaluate((v: HTMLVideoElement) => v.readyState))
      .toBeGreaterThan(0);
    await player.evaluate((v: HTMLVideoElement) => {
      v.currentTime = v.duration - 0.4;
      return v.play();
    });
    await expect(screen.getByText(/Quedó una parte sin ver/)).toBeVisible();
    await expect(keep).toHaveCount(0);
    await expect(saveMovie).toHaveCount(0);
    await screen
      .getByRole("button", { name: "Volver a ver desde el principio" })
      .click();
    await expect(screen.getByText("Pausa · Otra grabación")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect(player).toHaveJSProperty("paused", true);
    await expect(saveMovie).toHaveCount(0);
    await player.evaluate((v: HTMLVideoElement) => v.play());
    await expect(saveMovie).toHaveCount(0);
    await expect(saveMovie).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(320);
    const event = page.waitForEvent("download");
    await saveMovie.click();
    const download = await event;
    expect(download.suggestedFilename()).toBe("Dos-grabaciones.mp4");
    const bytes = readFileSync(await download.path());
    expect(bytes.equals(await reviewed.body())).toBe(true);
    expect(streamFrames(bytes)).toContainEqual({
      codec_type: "video",
      nb_read_frames: "111",
    });
    await keep.click();
    await expect(screen.getByRole("status")).toContainText("Guardada en");
    await expect(shelf).toContainText("Dos grabaciones · Copia");
    await shelf.getByRole("button", { name: "Ver película privada" }).click();
    const stored = shelf.getByLabel("Película privada guardada");
    await stored.evaluate((v: HTMLVideoElement) => v.play());
    await player.evaluate((v: HTMLVideoElement) => v.play());
    await expect(stored).toHaveJSProperty("paused", true, { timeout: 2000 });
    await expect(player).toHaveJSProperty("paused", false);
    await stored.evaluate((v: HTMLVideoElement) => v.play());
    await expect(player).toHaveJSProperty("paused", true, { timeout: 2000 });
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect(stored).toHaveJSProperty("paused", true);
    await stored.evaluate(async (v: HTMLVideoElement) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        get: () => true,
      });
      try {
        await v.play().catch(() => {});
      } finally {
        Reflect.deleteProperty(document, "hidden");
      }
    });
    await expect(stored).toHaveJSProperty("paused", true, { timeout: 2000 });
    update(1, String(notes[1]));
    const blocked = page.waitForResponse(
      (r) => r.request().postData()?.includes("prepared") ?? false,
    );
    await saveMovie.click();
    expect((await blocked).status()).toBe(409);
    await expect(screen).toHaveCount(0);
    await expect(page.getByText(/Vuelve a buscar la frase/)).toBeVisible();
    await page.reload();
    await expect(form).toHaveCount(0);
    await expect(shelf).not.toContainText(/1998|2007|tren|Álbum|Índigo/);
    const hidden = await page.request.get(
      "/@fs" + join(root, "private-pairs.sqlite"),
    );
    expect([403, 404]).toContain(hidden.status());
    const savedResponse = page.waitForResponse(
      (r) =>
        r.headers()["content-type"] === "video/mp4" &&
        r.request().method() === "POST",
    );
    await shelf.getByRole("button", { name: "Ver película privada" }).click();
    const response = await savedResponse;
    expect(response.headers()["cache-control"]).toContain("no-store");
    expect(await response.body()).toEqual(bytes);
    const savedPlayer = shelf.getByLabel("Película privada guardada");
    await expect(savedPlayer).toHaveJSProperty("paused", true);
    await savedPlayer.evaluate((v: HTMLVideoElement) => v.play());
    await expect(savedPlayer).toHaveJSProperty("ended", true);
    await shelf.getByRole("button", { name: "Quitar copia" }).click();
    await shelf.getByRole("button", { name: "Conservar copia" }).click();
    await expect(savedPlayer).toHaveCount(1);
    // Keep one live player in front while another owner tab removes that copy.
    const other = await page.context().newPage();
    try {
      await other.goto("/");
      await other.getByRole("button", { name: "Ver película privada" }).click();
      const active = other.getByLabel("Película privada guardada");
      await other.bringToFront();
      await active.evaluate((v: HTMLVideoElement) => v.play());
      const handle = await active.elementHandle();
      await shelf
        .getByRole("button", { name: "Quitar copia" })
        .evaluate((b: HTMLButtonElement) => b.click());
      await shelf
        .getByRole("button", { name: "Sí, quitar esta copia" })
        .evaluate((b: HTMLButtonElement) => b.click());
      await expect(shelf).toHaveCount(0);
      await expect(active).toHaveCount(0, { timeout: 4500 });
      expect(
        await handle!.evaluate((v) => (v as HTMLVideoElement).paused),
      ).toBe(true);
    } finally {
      await other.close();
    }
    await page.reload();
    await expect(
      page.getByRole("heading", { name: "Mis proyectos" }),
    ).toBeVisible();
    await expect(shelf).toHaveCount(0);
  } finally {
    db.prepare("DELETE FROM projects WHERE id=?").run(background);
    ids.forEach((id, i) => {
      save.run(before[i], id);
      update(i, String(notes[i]));
    });
    for (const path of tmp) unlinkSync(path);
    db.close();
  }
});

test("una frase marcada abre el original y la película actual en su fotograma", async ({
  page,
  request,
}) => {
  const { WORKSPACE_ROOT: root } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { timeout: 5000 });
  const seed: Project = JSON.parse(
    String(
      db.prepare("SELECT data FROM projects WHERE id=?").get(lakeId)!.data,
    ),
  );
  const id = randomUUID();
  const words = "Siempre vuelve el colibrí";
  const clip = {
    ...seed.catalog!.clips[0],
    sourceHash: hash(id),
    transcript: null,
  };
  const p = {
    ...seed,
    id,
    name: "Prueba de la frase",
    catalog: {
      ...seed.catalog!,
      projectId: id,
      clips: [clip] as [typeof clip],
    },
  };
  const dir = join(root, id, "artifacts");
  mkdirSync(dir, { recursive: true });
  const source = join(root, lakeId, "artifacts", clip.proxyId);
  copyFileSync(source, join(dir, clip.proxyId));
  for (const frame of new Set(clip.keyframeIds))
    copyFileSync(join(root, lakeId, "artifacts", frame), join(dir, frame));
  const [, wav] = pinFinderRecording(root, p);
  const otherWav = join(dir, "other.wav");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=330:r=48000:d=4",
    "-ac",
    "2",
    otherWav,
  ]);
  const movieId = hash(id + "film") + ".mp4";
  const movieFile = join(dir, movieId);
  // Remove the first 15 source frames from the picture and matching sound.
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-i",
    source,
    "-vf",
    "trim=start_frame=15,setpts=PTS-STARTPTS",
    "-af",
    "atrim=start_sample=24000,asetpts=PTS-STARTPTS",
    "-threads",
    "1",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
    movieFile,
  ]);
  const movieBytes = readFileSync(movieFile);
  const digest = createHash("sha256").update(movieBytes).digest("hex");
  p.grid = {
    method: "none",
    musicHash: hash("synthetic score"),
    confidence: null,
    beats: [],
    onsets: [],
  };
  p.edl = compile(
    {
      acts: [
        [15, 40],
        [40, 80],
        [80, 120],
      ].map(([inFrame, outFrame]) => [
        {
          clipId: clip.clipId,
          inFrame,
          outFrame,
          keepOriginalAudio: true,
        },
      ]),
    },
    p.catalog,
    p.revision,
  );
  const receipt = captionProject().output!.receipt!;
  p.output = {
    id: movieId,
    revision: p.revision,
    frames: 105,
    receipt: {
      ...receipt,
      mixId: mixIdentity(p.musicId, p.grid.musicHash, p.edl.acts),
      final: {
        ...receipt.final,
        width: 160,
        height: 90,
        frames: 105,
        sha256: digest,
      },
    },
  };
  db.prepare("INSERT INTO projects VALUES(?,?)").run(id, JSON.stringify(p));
  db.prepare("INSERT INTO revisions(project,rev,data) VALUES(?,?,?)").run(
    id,
    p.revision,
    JSON.stringify(p),
  );
  db.prepare(
    "INSERT INTO published_films(project,rev,movie,data) VALUES(?,?,?,?)",
  ).run(id, p.revision, p.output.id, JSON.stringify(p.output));
  const mark = (inFrame: number) =>
    writeStore(root, (notebook) =>
      notebook.prepare("INSERT OR REPLACE INTO memories VALUES(?,?,?)").run(
        id,
        1,
        JSON.stringify({
          ...emptyNotes,
          entries: [
            {
              sourceHash: clip.sourceHash,
              year: 1998,
              subject: "Jardín",
              evidence: "Ficha privada del colibrí",
            },
          ],
          voiceMarks: [
            { sourceHash: clip.sourceHash, inFrame, outFrame: 65, words },
          ],
        }),
      ),
    );
  try {
    mark(32);
    await page.setViewportSize({ width: 375, height: 812 });
    const list = await searchFor(page, "vuelve el colibrí");
    await expect(page.getByText(/No encontramos coincidencias/)).toBeVisible();
    const consent = page.getByRole("checkbox", {
      name: "Buscar en mis frases marcadas",
    });
    await expect(consent).not.toBeChecked();
    await consent.focus();
    await page.keyboard.press("Space");
    const query = page.getByRole("searchbox");
    await query.press("Enter");
    await expect(list.getByRole("listitem")).toHaveCount(1);
    await expect(list).toContainText(words);
    await expect(page.getByText("Ficha privada del colibrí")).toHaveCount(0);
    await expect(page.locator("video")).toHaveCount(0);
    const listening = page.waitForRequest((r) =>
      new URL(r.url()).searchParams.has("yearReview"),
    );
    await list.getByRole("button", { name: "Escuchar el original" }).click();
    const played = await listening;
    const again = () =>
      request.get(played.url(), {
        headers: {
          "X-Heirloom-Selection": played.headers()["x-heirloom-selection"],
        },
      });
    const video = list.locator("video");
    await expect(video).toHaveAttribute("src", /^blob:/);
    const oldVideo = await video.elementHandle();
    const savedWav = readFileSync(wav);
    copyFileSync(otherWav, wav);
    expect.soft((await again()).status()).toBe(404);
    writeFileSync(wav, savedWav);
    // A different, fully playable proxy must also fail.
    copyFileSync(movieFile, join(dir, clip.proxyId));
    expect.soft((await again()).status()).toBe(404);
    copyFileSync(source, join(dir, clip.proxyId));
    expect((await again()).status()).toBe(200);
    const movie = list.getByRole("button", { name: "Ver en la película" });
    await movie.focus();
    await page.keyboard.press("Enter");
    await expect
      .poll(() =>
        video.evaluate((v) =>
          v instanceof HTMLVideoElement && v.readyState >= 2 && v.paused
            ? v.currentTime
            : -1,
        ),
      )
      .toBeCloseTo(17 / 30, 3);
    expect(
      await oldVideo!.evaluate(
        (v) => v instanceof HTMLVideoElement && v.paused && !v.isConnected,
      ),
    ).toBe(true);
    const url = await video.getAttribute("src");
    expect(url).toBeTruthy();
    expect(decodeURIComponent(url!)).not.toMatch(/colibr|siempre|vuelve/i);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    const range = () => request.get(url!, { headers: { Range: "bytes=0-63" } });
    const partial = await range();
    expect(partial.status()).toBe(206);
    expect(partial.headers()["cache-control"]).toContain("no-store");
    const live = db.prepare("UPDATE projects SET data=? WHERE id=?");
    const checkpoint = db.prepare(
      "UPDATE revisions SET data=? WHERE project=? AND rev=?",
    );
    // A proposed cut mutes the line. Only the already published edition is open here.
    const proposal = {
      ...p.edl!,
      revision: p.revision + 1,
      acts: p.edl!.acts.map((act) =>
        act.map((cut) => ({ ...cut, keepOriginalAudio: false })),
      ),
    };
    live.run(JSON.stringify({ ...p, proposal, proposalId: "pending" }), id);
    expect.soft((await range()).status()).toBe(206);
    const failed = { ...p, run: { ...p.run, status: "failed" } };
    live.run(JSON.stringify(failed), id);
    expect.soft((await range()).status()).toBe(206);
    // A matching file name alone cannot repair a failed checkpoint or a changed edit.
    checkpoint.run(JSON.stringify(failed), id, p.revision);
    expect((await range()).status()).toBe(404);
    checkpoint.run(JSON.stringify(p), id, p.revision);
    live.run(
      JSON.stringify({ ...failed, edl: { ...proposal, revision: p.revision } }),
      id,
    );
    expect((await range()).status()).toBe(404);
    live.run(JSON.stringify(p), id);
    // A cached delivery, an old checkpoint, or a replacement mark cannot authorize this link.
    await list.getByRole("button", { name: "Cerrar película" }).click();
    writeFileSync(movieFile, "damaged synthetic film");
    expect((await range()).status()).toBe(404);
    const fallback = page.waitForResponse(
      (r) =>
        r.request().method() === "POST" &&
        !!r.request().postData()?.includes("clipNumber"),
    );
    await movie.click();
    const checked = await fallback;
    expect(checked.headers()["cache-control"]).toContain("no-store");
    expect(checked.request().postData()).not.toMatch(
      /siempre|vuelve|colibr|Ficha|query/i,
    );
    expect(await checked.text()).not.toMatch(/siempre|vuelve|colibr|Ficha/i);
    await expect(
      list.getByText(
        "No se pudo abrir esta película. Puedes escuchar el original.",
      ),
    ).toBeVisible({ timeout: 5000 });
    await expect(movie).toBeDisabled();
    await expect(query).toHaveValue("vuelve el colibrí");
    await expect(list).toContainText(words);
    await list.getByRole("button", { name: "Escuchar el original" }).click();
    await expect(video).toHaveAttribute("src", /^blob:/);
    await query.press("Enter");
    await expect(movie).toBeEnabled();
    copyFileSync(otherWav, wav);
    await movie.click();
    await expect(list).toHaveCount(0, { timeout: 5000 });
    await expect(query).toHaveValue("");
    writeFileSync(wav, savedWav);
    await query.fill("vuelve el colibrí");
    await query.press("Enter");
    await expect(list).toContainText(words);
    writeFileSync(movieFile, movieBytes);
    live.run(
      JSON.stringify({ ...p, revision: p.revision + 1, history: [p.output] }),
      id,
    );
    expect((await range()).status()).toBe(404);
    live.run(JSON.stringify(p), id);
    db.prepare("DELETE FROM revisions WHERE project=?").run(id);
    expect((await range()).status()).toBe(404);
    db.prepare("INSERT INTO revisions(project,rev,data) VALUES(?,?,?)").run(
      id,
      p.revision,
      JSON.stringify(p),
    );
    // Hold the browser's film request until another profile has moved the mark.
    await query.press("Enter");
    await expect(movie).toBeEnabled();
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const pending = page.waitForRequest((req) =>
      new URL(req.url()).searchParams.has("markedFilm"),
    );
    await page.route(
      "**/*markedFilm=*",
      async (route) => {
        await held;
        await route.continue();
      },
      { times: 1 },
    );
    await movie.click();
    await pending;
    mark(36);
    release();
    expect((await range()).status()).toBe(404);
    await expect(list).toHaveCount(0);
    await expect(query).toHaveValue("");
    await expect(video).toHaveCount(0);
    await query.fill("vuelve el colibrí");
    await query.press("Enter");
    await expect(list).toContainText(words);
    const legacy = { ...p };
    delete legacy.editingDigests;
    live.run(JSON.stringify(legacy), id);
    checkpoint.run(JSON.stringify(legacy), id, p.revision);
    await query.press("Enter");
    await expect(
      list.getByRole("button", { name: "Escuchar el original" }),
    ).toBeDisabled();
    await expect(movie).toBeEnabled();
    await movie.click();
    await expect
      .poll(() =>
        video.evaluate((v) =>
          v instanceof HTMLVideoElement && v.paused ? v.currentTime : -1,
        ),
      )
      .toBeCloseTo(21 / 30, 3);
    await consent.uncheck();
    await expect(list).toHaveCount(0);
    await expect(query).toHaveValue("");
    // A hidden owner view releases its permission and clears a newly entered clue.
    await consent.check();
    await query.fill("vuelve el colibrí");
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    await expect(consent).not.toBeChecked();
    await expect(query).toHaveValue("");
  } finally {
    writeStore(root, (notebook) =>
      notebook.prepare("DELETE FROM memories WHERE project=?").run(id),
    );
    db.prepare("DELETE FROM revisions WHERE project=?").run(id);
    db.prepare("DELETE FROM published_films WHERE project=?").run(id);
    db.prepare("DELETE FROM projects WHERE id=?").run(id);
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
