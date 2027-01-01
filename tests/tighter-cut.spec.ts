import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("review the removed original frames and the corresponding join before approving a shorter album", async ({
  page,
}) => {
  test.setTimeout(240000);
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const files = readdirSync("public/demo")
    .filter((name) => name.endsWith(".jpg"))
    .sort()
    .map((name, index) => ({
      name: "foto-" + (index + 1) + ".jpg",
      mimeType: "image/jpeg",
      buffer: readFileSync(join("public/demo", name)),
    }));
  // Re-encode the pixels so the second photograph has different JPEG data.
  files.splice(1, 0, {
    ...files[0],
    name: "foto-1b.jpg",
    buffer: execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        "pipe:0",
        "-frames:v",
        "1",
        "-threads",
        "1",
        "-q:v",
        "2",
        "-f",
        "mjpeg",
        "pipe:1",
      ],
      { input: files[0].buffer, maxBuffer: 8000000 },
    ),
  });
  execFileSync("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=230:d=40",
    join(env.IMPORT_ROOT, "Tono comparacion.wav"),
  ]);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Cuaderno de fotos");
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page
    .getByLabel("Pista musical")
    .selectOption({ label: "Tono comparacion.wav" });
  await page.getByLabel("Duración en segundos").fill("36");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 140000 });
  const id = new URL(page.url()).pathname.split("/")[2];
  const project = (): Project =>
    JSON.parse(
      readFileSync(join(env.WORKSPACE_ROOT, id, "manifest.json"), "utf8"),
    );
  const original = project();
  await page.getByRole("button", { name: "Hablar con el director" }).click();
  const chat = page.getByRole("dialog", { name: "Cuaderno de fotos" });
  const message = chat.getByLabel("Mensaje para el director");
  await message.fill(
    "Make a shorter version without losing the important moments.",
  );
  await message.press("Enter");
  await expect(
    chat.getByText(/foto de 120 a 105 fotogramas/).first(),
  ).toBeVisible();
  await chat.getByText(/Comparar cortes y sonido/).click();
  const comparison = chat.getByRole("region", {
    name: "Comparación de montaje",
  });
  const select = comparison.getByLabel("Recorte que quieres comparar");
  await expect(select.getByRole("option")).toHaveCount(3);
  await select.selectOption("1");
  const range = comparison.getByLabel("Posición del montaje");
  await expect(range).toHaveValue("585");
  await expect(
    comparison.getByRole("button", { name: "Versión guardada" }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(
    chat.getByRole("button", { name: "Pasar a revisión" }),
  ).toBeDisabled();
  await comparison
    .getByRole("button", { name: "Ver unión en la propuesta" })
    .click();
  await expect(range).toHaveValue("570");
  await comparison
    .getByRole("button", { name: "Ver fragmento retirado" })
    .click();
  await expect(range).toHaveValue("585");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await chat.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await chat.getByRole("button", { name: "Deshacer cambio" }).click();
  await expect(select).toHaveCount(0);
  expect(project().edl).toEqual(original.edl);
  await message.fill("Remove the repetitive shots.");
  await message.press("Enter");
  await expect(chat.getByText(/Conservo la toma 1/)).toBeVisible();
  await chat.getByRole("button", { name: "Pasar a revisión" }).click();
  await expect(
    page.getByRole("heading", { name: "Propuesta pendiente" }),
  ).toBeVisible();
  const review = project();
  expect(review.edl).toEqual(original.edl);
  expect(review.proposal!.durationFrames).toBe(
    original.edl!.durationFrames - 120,
  );
  await page.getByRole("button", { name: "Aceptar y exportar" }).click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 100000 });
  await expect
    .poll(() => project().output?.revision, { timeout: 100000 })
    .toBe(original.revision + 1);
  const published = project();
  expect(published.edl!.acts).toEqual(review.proposal!.acts);
  expect(published.output?.receipt?.final).toMatchObject({
    passed: true,
    frames: 960,
  });
  expect(published.history).toContainEqual(original.output);
});
