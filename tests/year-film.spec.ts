import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { cameraJpeg } from "./year-capture-fixture";

test("dos fotos documentadas se comparan antes de aprobar una versión sin títulos privados", async ({
  page,
}) => {
  test.setTimeout(240000);
  const files = [1939, 1934].map((year, i) => ({
    name: "Prueba" + i + ".jpg",
    mimeType: "image/jpeg",
    buffer: cameraJpeg(
      year + ":05:10 09:12:00",
      0x9003,
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "smptebars=s=320x180",
        "-vf",
        "hue=h=" + (40 + i * 150),
        "-frames:v",
        "1",
        "-threads",
        "1",
        "-f",
        "mjpeg",
        "-",
      ]),
    ),
  }));
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Película de prueba");
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByText("Crear montaje").click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+\/?$/);
  await expect(page.getByText("Editar montaje")).toBeVisible({
    timeout: 90000,
  });
  await page.getByRole("link", { name: "Clips" }).click();
  const notebook = page.getByText("Recuerdos entre años", { exact: true });
  await notebook.click();
  await page
    .getByRole("button", { name: "Buscar fechas en mis fotos" })
    .click();
  const dates = page.getByRole("region", {
    name: "Revisión de fechas de cámara",
  });
  await dates.getByRole("checkbox", { name: /1934/ }).check();
  await dates.getByRole("checkbox", { name: /1939/ }).check();
  await dates
    .getByLabel("Evento de las fotos marcadas")
    .fill("Cumpleaños ficticio");
  await dates.getByRole("button", { name: "Guardar 2 notas" }).click();
  const proposal = page.getByRole("region", { name: "Propuesta de película" });
  await expect(proposal).toContainText("2 fotos · 7,2 s");
  await expect(proposal).toContainText("Walzer");
  await expect(proposal).not.toContainText("Cumpleaños ficticio");
  const key = "heirloom:edit:" + new URL(page.url()).pathname.split("/")[2];
  await page.evaluate((key) => sessionStorage.setItem(key, "pending"), key);
  await page.reload();
  await notebook.click();
  await expect(page.getByText(/Hay un borrador pendiente/)).toBeVisible();
  await expect(proposal).toHaveCount(0);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), key)).toBe(
    "pending",
  );
  await page.evaluate((key) => sessionStorage.removeItem(key), key);
  await page.reload();
  await notebook.click();
  const approve = proposal.getByRole("button", { name: "Aprobar y exportar" });
  const compare = proposal.getByText(/Comparar cortes y sonido/);
  await expect(approve).toHaveCount(0);
  await compare.click();
  await expect(approve).toBeVisible();
  await proposal.getByRole("button", { name: "Versión guardada" }).click();
  await expect(proposal).toContainText("6.0 s");
  await expect(approve).toBeDisabled();
  await expect(proposal.getByText(/Vuelve a Propuesta/)).toBeVisible();
  await proposal.getByRole("button", { name: "Propuesta" }).click();
  await expect(proposal).toContainText("7.2 s");
  await expect(approve).toBeEnabled();
  await compare.click();
  await expect(approve).toHaveCount(0);
  await expect(page.getByText(/Versión 1/).first()).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await compare.click();
  await expect(approve).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await approve.click();
  await expect(proposal).toHaveCount(0);
  await page.getByRole("link", { name: "Ver la exportación" }).click();
  await expect(page.getByText(/216 frames/)).toBeVisible({ timeout: 90000 });
  await expect(page.getByLabel("Comparar con otra exportación")).toBeVisible();
  await expect(page.getByText("Cumpleaños ficticio")).toHaveCount(0);
});
