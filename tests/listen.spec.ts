import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { copyFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { captionProject } from "./caption-project";

test("del resumen sin palabras a escuchar un fragmento local por su tiempo", async ({
  page,
}, info) => {
  const { WORKSPACE_ROOT, IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const project = captionProject(
    null,
    {
      description: "Prueba de escucha",
      frames: 120,
      voice: [
        { inFrame: 30, outFrame: 55 },
        { inFrame: 75, outFrame: 90 },
      ],
    },
    [{ text: "Frase privada de prueba", inFrame: 40, outFrame: 57 }],
  );
  project.id = randomUUID();
  project.name = "Escucha sin conexión";
  project.protectVoices = true;
  project.interpretDialogue = true;
  project.transcriptionWarnings = 1; // Older projects lack a per-clip reason.
  delete project.output;
  delete project.edl;
  const dir = join(WORKSPACE_ROOT, project.id, "artifacts");
  mkdirSync(dir, { recursive: true });
  // Store a 30 fps proxy as the indexer does for this 25 fps source.
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-i",
    join(IMPORT_ROOT, "Prueba", "B.mp4"),
    "-vf",
    "fps=30",
    "-threads",
    "1",
    "-c:a",
    "copy",
    join(dir, "b.mp4"),
  ]);
  copyFileSync(
    "public/demo/1470071459604-3b5ec3a7fe05.jpg",
    join(dir, "c.jpg"),
  );
  const [candidate, transcribed] = project.catalog!.clips;
  const media = { keyframeIds: ["c.jpg", "c.jpg", "c.jpg"], proxyId: "b.mp4" };
  project.catalog = {
    ...project.catalog!,
    projectId: project.id,
    clips: [
      { ...candidate, ...media },
      { ...transcribed, ...media },
    ],
  };

  const sql = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"));
  sql.exec("PRAGMA busy_timeout=5000");
  sql
    .prepare("INSERT INTO projects(id,data) VALUES(?,?)")
    .run(project.id, JSON.stringify(project));
  sql.close();
  const requests: string[] = [];
  await page.route("**/*", (route) => {
    if (
      !["localhost", "127.0.0.1"].includes(
        new URL(route.request().url()).hostname,
      )
    ) {
      requests.push(route.request().url());
      return route.abort();
    }
    return route.continue();
  });
  await page.addInitScript(() => {
    document.addEventListener(
      "playing",
      (event) => {
        if (event.target instanceof HTMLVideoElement)
          event.target.dataset.firstPlaybackTime ??= String(
            event.target.currentTime,
          );
      },
      true,
    );
  });
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/projects/" + project.id);
  const summary = page.getByRole("region", { name: "Audio para escuchar" });
  await expect(summary).toContainText(
    "2 fragmentos sin transcripción en 1 clip",
  );
  await expect(summary).not.toContainText(
    /Whisper|falló|no se pudo|privada|Prueba de escucha/i,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await info.attach("resumen", {
    body: await summary.screenshot(),
    contentType: "image/png",
  });
  await summary.getByRole("link", { name: "Revisar en Clips" }).click();
  const finder = page.getByRole("search", {
    name: "Buscar momentos en los clips",
  });
  await expect(finder.getByLabel("Momento", { exact: true })).toHaveValue(
    "listen",
  );
  await page.reload();
  await expect(finder.getByLabel("Momento", { exact: true })).toHaveValue(
    "listen",
  );
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.getByText(/Frase privada de prueba/)).toHaveCount(0);
  await finder.getByRole("button", { name: "Coincidencia siguiente" }).click();
  await info.attach("fragmentos", {
    body: await finder.screenshot(),
    contentType: "image/png",
  });
  await finder
    .getByRole("button", { name: /Clip 1 · Por escuchar · 2,50 s/ })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("status")).toContainText(
    "Fin del momento · 2,50 s – 3,00 s",
  );
  const player = dialog.locator("video");
  const start = Number(await player.getAttribute("data-first-playback-time"));
  expect(start).toBeGreaterThanOrEqual(0);
  expect(start).toBeLessThan(0.25);
  await expect(player).toHaveAttribute("src", /^blob:/);
  await expect(player).toHaveJSProperty("muted", false);
  await expect(player).toHaveJSProperty("paused", true);
  expect(
    await player.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(0.5, 1);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await finder.getByRole("button", { name: "Restablecer" }).click();
  await expect(page.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByText(/Frase privada de prueba/)).toBeVisible();
  expect(requests).toEqual([]);
});
