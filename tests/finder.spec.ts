import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync, renameSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";
import { writeStore } from "../src/server/editorial/year-store";
import { emptyNotes } from "../src/server/editorial/years";

const privateWords =
  "Esta frase privada tiene café anturio y palabras reservadas";
const privateNote = "Celebración de Índigo";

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
    "testsrc2=s=320x180:r=30:d=4",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=450:d=4",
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
  if (notes) await form.getByRole("checkbox").check();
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
  const optIn = search.getByRole("checkbox");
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
  await expect
    .poll(() =>
      video.evaluate((element: HTMLVideoElement) => element.currentTime),
    )
    .toBeGreaterThanOrEqual(2.39);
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
  ).toBeCloseTo(3.2, 1);
  expect(
    await video.evaluate((element: HTMLVideoElement) => element.paused),
  ).toBe(true);
  await testInfo.attach("finder-playback", {
    body: await page.screenshot(),
    contentType: "image/png",
  });
  await page.keyboard.press("Escape");
  await expect(player).toHaveCount(0);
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
      await found.getByRole("button", { name: /en Clips/ }).click();
      const dialog = page.getByRole("dialog");
      await expect(
        dialog.getByRole("heading", { name: "Café anturio del barrio" }),
      ).toBeVisible();
      const video = dialog.locator("video");
      await expect
        .poll(() =>
          video.evaluate(
            (v: HTMLVideoElement) => !v.seeking && v.readyState >= 2,
          ),
        )
        .toBe(true);
      await expect(dialog.getByText(/audio reservado/i)).toBeVisible({
        timeout: 2000,
      });
      const start = clue === "abrazo" ? 43 / 30 : 0;
      const end = clue === "abrazo" ? 89 / 30 : 4;
      const snapshot = await video.evaluate((v: HTMLVideoElement) => ({
        src: v.currentSrc,
        paused: v.paused,
        time: v.currentTime,
      }));
      expect(snapshot.src).toMatch(/0002\/[^/]+\.mp4$/);
      expect(snapshot.paused).toBe(true);
      expect(snapshot.time).toBeCloseTo(start, 2);
      expect(events).toEqual([]);
      await dialog
        .getByRole("button", { name: /Reproducir con audio/ })
        .click();
      await expect
        .poll(() => events)
        .toContainEqual({ type: "playing", src: snapshot.src });
      await expect(video).toHaveJSProperty("paused", true);
      expect(
        await video.evaluate((v: HTMLVideoElement) => v.currentTime),
      ).toBeCloseTo(end, 2);
      expect([...new Set(events.map((event) => event.src))]).toEqual([
        snapshot.src,
      ]);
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
  await expect(video).toHaveAttribute("src", /0001\//);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThanOrEqual(4 / 30);
  await expect(preview.getByText(/Fin del momento/)).toBeVisible();
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(32 / 30, 1);
  await found
    .getByRole("listitem")
    .filter({ hasText: "Barrio" })
    .getByRole("button", { name: /aquí/ })
    .click();
  await expect(preview).toContainText("Barrio");
  await expect(video).toHaveAttribute("src", /0002\//);
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThanOrEqual(92 / 30);
  await expect(preview.getByText(/Fin del momento/)).toBeVisible();
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(117 / 30, 1);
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
});

test("la frase con risa reproduce las palabras en el segundo uno", async ({
  page,
}) => {
  const found = await searchFor(page, "Mi risa se escucha en el pasillo");
  await expect(found).toContainText("Frase transcrita");
  await found.getByRole("button", { name: /Escuchar en Clips/ }).click();
  const dialog = page.getByRole("dialog");
  const video = dialog.locator("video");
  await expect(video).toHaveAttribute("src", /0002\//);
  await expect
    .poll(() =>
      video.evaluate(
        (v: HTMLVideoElement) =>
          !v.muted &&
          !v.paused &&
          v.currentTime >= 1 &&
          v.currentTime < 53 / 30,
      ),
    )
    .toBe(true);
  await expect(dialog.getByText(/Fin del momento/)).toBeVisible();
  expect(
    await video.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(53 / 30, 1);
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
