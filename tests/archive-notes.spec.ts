import { expect, test } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("las notas viajan solo al elegirlas y vuelven con Inicio desactivado", async ({
  page,
}) => {
  test.setTimeout(200000);
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const entries = ["A.mp4", "B.mp4"].map((file, i) => ({
    sourceHash: createHash("sha256")
      .update(readFileSync(join(IMPORT_ROOT, "Prueba", file)))
      .digest("hex"),
    year: 2001 + i,
    event: "Feria imaginaria",
    evidence: "Ficha privada " + i,
  }));
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Mi copia con notas");
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: "Prueba" });
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByText("Crear montaje").click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+\/?$/);
  await expect(page.getByText("Editar montaje")).toBeVisible({
    timeout: 90000,
  });
  const preview = page.getByRole("link", { name: "Vista previa", exact: true });
  const clips = page.getByRole("link", { name: "Clips", exact: true });
  const notebook = page.getByText("Recuerdos entre años", { exact: true });
  const home = page.getByLabel(/Sugerir en Inicio/);
  const open = page.getByText("Guardar una copia privada");
  const backup = page.getByRole("region", { name: "Copia privada" });
  const include = backup.getByLabel(/Incluir .*notas privadas/);
  await preview.click();
  await open.click();
  await expect(backup.getByLabel(/Incluir subtítulos/)).toBeVisible();
  await expect(include).toHaveCount(0);
  await clips.click();
  await notebook.click();
  await page.getByLabel("Importar notas").setInputFiles({
    name: "notas.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, entries })),
  });
  await expect(page.getByText("Feria imaginaria").first()).toBeVisible();
  // The recovered project must inherit neither dismissal nor Home consent.
  // The original should never add a card to the shared test library.
  const idea = page.getByRole("region", { name: "Historia sugerida" });
  await idea.getByRole("button", { name: "Descartar esta idea" }).click();
  await expect(idea).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: /Restaurar ideas descartadas/ }),
  ).toBeVisible();
  await home.click();
  await expect(home).toBeChecked();
  await expect(home).toBeEnabled();
  await preview.click();
  await open.click();
  await expect(include).toBeVisible();
  await expect(include).not.toBeChecked();
  await expect(backup).not.toContainText("Feria imaginaria");
  await include.check();
  await open.click();
  await expect(backup).not.toBeVisible();
  await open.click();
  await expect(include).not.toBeChecked();
  await include.check();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(backup).toContainText("sin cifrar");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await backup
    .getByRole("button", { name: "Crear copia en este equipo" })
    .click();
  await expect(backup.getByText("Copia verificada")).toBeVisible();
  await expect(backup).toContainText(/archivos comprobados · 2 notas privadas/);
  const folder = (await backup.locator("code").innerText()).split("/").at(-1)!;
  await page.goto("/");
  await page.getByText("Recuperar una copia", { exact: true }).click();
  await page.getByLabel("Copia guardada").selectOption({ label: folder });
  const recovery = page.getByRole("region", { name: "Recuperación local" });
  await expect(recovery).toContainText("2 notas privadas sin cifrar");
  await expect(recovery).toContainText("Inicio quedarán desactivadas");
  await expect(recovery).not.toContainText("Ficha privada");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await recovery
    .getByRole("button", { name: "Recuperar como proyecto nuevo" })
    .click();
  await recovery.getByRole("link", { name: "Ver película recuperada" }).click();
  await expect(
    page.getByRole("heading", { name: "Mi copia con notas · Recuperada" }),
  ).toBeVisible();
  await clips.click();
  await notebook.click();
  await expect(idea).toContainText("Feria imaginaria");
  await expect(home).not.toBeChecked();
});
