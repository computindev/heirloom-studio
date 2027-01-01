import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("el dueño termina aquí después de un análisis parcial y dirige en local", async ({
  page,
}) => {
  test.setTimeout(180000);
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const album = "Volver al verano";
  const folder = join(env.IMPORT_ROOT, album);
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(env.IMPORT_ROOT, "Prueba", "A.mp4"), join(folder, "A.mp4"));
  // A 117-frame video with audible calibration tone selects the partial
  // result in the Playwright transport. No network or private sources.
  execFileSync("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-i",
    join(env.IMPORT_ROOT, "Prueba", "B.mp4"),
    "-vf",
    "fps=30",
    "-frames:v",
    "117",
    "-threads",
    "1",
    join(folder, "B.mp4"),
  ]);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill(album);
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: album });
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel("Duración en segundos").fill("4");
  await page
    .getByRole("combobox", { name: "Modo", exact: true })
    .selectOption("automatic");
  await page.getByLabel(/Autorizo enviar muestras/).check();
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(page.getByRole("alert")).toContainText(
    "Análisis pendiente en 1 de 2 clips",
  );
  const id = new URL(page.url()).pathname.split("/")[2];
  const state = (): Project =>
    JSON.parse(
      readFileSync(join(env.WORKSPACE_ROOT, id, "manifest.json"), "utf8"),
    );
  const before = state();
  expect(before.usage).toHaveLength(3);
  expect(before.catalog?.clips[1].transcript?.[0].text).toBe(
    "Prueba de luciérnagas",
  );
  await expect(
    page.getByRole("button", { name: "Montar en local" }),
  ).toHaveCount(0);
  const local = page.getByRole("button", { name: "Terminar en este equipo" });
  await expect(
    page.getByRole("button", { name: "Reintentar pendientes con Gemini" }),
  ).toBeVisible();
  page.once("dialog", async (dialog) => dialog.dismiss());
  await local.click();
  expect(state()).toEqual(before);
  await page.getByText("Clips", { exact: true }).click();
  await page.reload();
  page.once("dialog", async (dialog) => dialog.accept());
  await local.click();
  await expect(page.getByText(/Solo en este equipo/)).toBeVisible();
  await page
    .getByRole("link", { name: "Ver película" })
    .click({ timeout: 90000 });
  const after = state();
  expect(after.usage).toEqual(before.usage);
  expect(after.qa?.final).toMatchObject({ frames: 120, passed: true });
  expect(JSON.stringify(after)).not.toContain("luciérnagas");
  await page.reload();
  const video = page.locator("video").first();
  await video.evaluate((v: HTMLVideoElement) => v.play());
  await expect
    .poll(() => video.evaluate((v: HTMLVideoElement) => v.ended))
    .toBe(true);
  await page.getByRole("button", { name: "Hablar con el director" }).click();
  const dialog = page.getByRole("dialog", { name: album });
  const director = dialog.getByRole("combobox", {
    name: "Director",
    exact: true,
  });
  await expect(director).toHaveValue("local");
  for (const value of ["gemini", "openai"])
    await expect(
      director.locator('option[value="' + value + '"]'),
    ).toBeDisabled();
  await dialog.getByLabel("Mensaje para el director").fill("Título Verano");
  await dialog.getByLabel("Enviar al director").click();
  await expect(
    dialog.getByText("Título · Verano", { exact: true }),
  ).toBeVisible();
});
