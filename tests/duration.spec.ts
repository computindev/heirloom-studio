import { test, expect } from "@playwright/test";
import { hash } from "../src/server/editorial/bounds";

test("una medición tardía de la pista respeta la selección mientras escribo", async ({
  page,
}) => {
  let ready!: () => void, finish!: () => void;
  const release = new Promise<void>((r) => (finish = r));
  const waiting = new Promise<void>((r) => (ready = r));
  const id = hash("Test.wav");
  await page.route(
    (url) => url.pathname.includes("_serverFn") && url.search.includes(id),
    async (route) => {
      const response = await route.fetch();
      ready();
      await release;
      await route.fulfill({ response });
    },
  );
  try {
    await page.goto("/");
    await page.getByText("Nuevo proyecto").click();
    await page.getByLabel("Nombre del proyecto").fill("El verano");
    await page
      .getByLabel("Carpeta de vídeos")
      .selectOption({ label: "Prueba" });
    await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
    await waiting;
    const seconds = page.getByLabel("Duración en segundos");
    await seconds.focus();
    await seconds.selectText();
    await expect(seconds).toHaveValue("30");
    const response = page.waitForResponse((r) => r.url().includes(id));
    finish();
    await response;
    // The measured length is visible, with the selected value ready to replace.
    await expect(page.getByText(/La pista dura 10 s/)).toBeVisible({
      timeout: 8000,
    });
    await page.keyboard.insertText("6");
    await expect(seconds).toHaveValue("6", { timeout: 4000 });
    await seconds.blur();
    await expect(
      page.getByRole("button", { name: "Crear montaje" }),
    ).toBeEnabled();
    await expect(seconds).toHaveValue("6");
  } finally {
    finish();
  }
});

test("conservar el silencio original mantiene la elección al importar fotos, elegir un estilo y editar", async ({
  page,
}) => {
  const { execFileSync } = await import("node:child_process");
  const { archivalSilence } = await import("../src/archival-silence");
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  const soundtrack = page.getByLabel("Pista musical");
  await expect(soundtrack).not.toHaveValue(archivalSilence);
  await soundtrack.selectOption({ label: "Conservar el silencio original" });
  await expect(
    page.getByText(/Studio comprueba toda la selección/),
  ).toBeVisible();
  await expect(
    page
      .getByRole("combobox", { name: "Modo", exact: true })
      .locator('option[value="automatic"]'),
  ).toBeDisabled();
  await expect(page.getByLabel(/Cuidar las voces/)).toHaveCount(0);
  await page.getByRole("button", { name: "Festivo", exact: true }).click();
  await expect(soundtrack).toHaveValue(archivalSilence);
  await expect(page.getByRole("dialog").locator("audio")).toHaveCount(0);
  await page.getByLabel("Seleccionar archivos").setInputFiles({
    name: "ventana.png",
    mimeType: "image/png",
    buffer: execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=128x72",
      "-frames:v",
      "1",
      "-threads",
      "1",
      "-c:v",
      "png",
      "-f",
      "image2pipe",
      "-",
    ]),
  });
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await expect(soundtrack).toHaveValue(archivalSilence);
  await page.getByLabel("Nombre del proyecto").fill("Ventana sin sonido");
  await page.getByLabel("Duración en segundos").fill("2");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(page.getByText("Editar montaje", { exact: true })).toBeVisible();
  await expect(
    page.getByLabel("Cambiar pista y volver a exportar"),
  ).toHaveCount(0);
  await page.getByText("Editar montaje", { exact: true }).click();
  await expect(
    page.getByText("Silencio original · Película sin banda sonora."),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: /Música en toma/ }),
  ).toHaveCount(0);
  await expect(page.locator("audio")).toHaveCount(0);
  await page.getByText("Vista previa", { exact: true }).click();
  await expect(page.getByText(/Silencio original verificado/)).toBeVisible();
  await expect(page.getByText(/LUFS|dBTP/)).toHaveCount(0);
});
