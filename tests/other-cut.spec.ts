import { expect, test } from "@playwright/test";
import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("an owner can request, discard, compare and approve a different local montage", async ({
  page,
}) => {
  test.setTimeout(180000);
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const album = "Otra mirada";
  const folder = join(env.IMPORT_ROOT, album);
  mkdirSync(folder, { recursive: true });
  for (const file of [
    "1470071459604-3b5ec3a7fe05.jpg",
    "1470770841072-f978cf4d019e.jpg",
    "1476514525535-07fb3b4ae5f1.jpg",
  ])
    copyFileSync(join("public/demo", file), join(folder, file));
  copyFileSync(join(env.IMPORT_ROOT, "Prueba", "B.mp4"), join(folder, "B.mp4"));
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill(album);
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: album });
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel(/Incluir fotos JPG/).check();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  const ready = page.getByRole("heading", { name: "Listo", exact: true });
  await expect(ready).toBeVisible({ timeout: 90000 });
  const id = page.url().split("/projects/")[1].split("/")[0];
  const manifest = (): Project =>
    JSON.parse(
      readFileSync(join(env.WORKSPACE_ROOT, id, "manifest.json"), "utf8"),
    );
  const original = manifest();
  const order = (edl: NonNullable<Project["edl"]>) =>
    edl.acts.flat().map((c) => c.clipId);
  const another = page.getByRole("button", { name: "Proponer otro montaje" });
  const review = page.getByRole("region", { name: "Propuesta pendiente" });
  await another.click();
  await expect(review).toBeVisible();
  await expect(another).toBeDisabled();
  const first = manifest();
  expect(order(first.proposal!)).not.toEqual(order(original.edl!));
  expect(first.edl).toEqual(original.edl);
  expect(first.output).toEqual(original.output);
  await review.getByRole("button", { name: "Descartar" }).click();
  await expect(review).toBeHidden();
  await page.reload();
  await another.click();
  await expect(review).toBeVisible();
  const next = manifest();
  expect(order(next.proposal!)).not.toEqual(order(original.edl!));
  expect(order(next.proposal!)).not.toEqual(order(first.proposal!));
  await review.getByText("Comparar cortes y sonido", { exact: true }).click();
  const compare = review.getByRole("region", {
    name: "Comparación de montaje",
  });
  await compare.getByRole("button", { name: "Versión guardada" }).click();
  const accept = review.getByRole("button", { name: "Aceptar y exportar" });
  await expect(accept).toBeDisabled();
  await compare.getByRole("button", { name: "Propuesta", exact: true }).click();
  await accept.click();
  await expect(page.getByText("Versión 2", { exact: true })).toBeVisible();
  await expect(ready).toBeVisible({ timeout: 90000 });
  const saved = manifest();
  expect(saved.edl).toEqual(next.proposal);
  expect(saved.output?.frames).toBe(original.output!.frames);
  expect(saved.history).toContainEqual(original.output);
  expect(saved.output?.receipt?.final.passed).toBe(true);
  expect(saved.output?.receipt?.final.sha256).not.toBe(
    original.output?.receipt?.final.sha256,
  );
  await another.click();
  await expect(page.getByText(/Ya viste los otros órdenes/)).toBeVisible();
  await expect(review).toHaveCount(0);
  expect(manifest().output).toEqual(saved.output);
});

test("the owner sees why one continuous recording cannot be reordered", async ({
  page,
}) => {
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const album = "Una grabación";
  const folder = join(env.IMPORT_ROOT, album);
  mkdirSync(folder, { recursive: true });
  copyFileSync(join(env.IMPORT_ROOT, "Prueba", "B.mp4"), join(folder, "B.mp4"));
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill(album);
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: album });
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel("Duración en segundos").fill("3");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Proponer otro montaje" }).click();
  await expect(
    page.getByText(/No encontré otro orden.*grabaciones continuas/),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Propuesta pendiente" }),
  ).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reintentar" })).toHaveCount(0);
  await expect(
    page.getByRole("link", { name: "Reproducir", exact: true }),
  ).toBeVisible();
});
