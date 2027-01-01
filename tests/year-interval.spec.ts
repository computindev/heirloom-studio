import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("a silent scan keeps a likely interval on the owner’s note", async ({
  page,
  context,
}, testInfo) => {
  await context.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  );
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const archival = process.env.HS_DANCE_SCAN;
  const scan = archival || testInfo.outputPath("copia.mp4");
  if (!archival)
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-i",
      join(IMPORT_ROOT, "Prueba", "A.mp4"),
      "-map",
      "0:v:0",
      "-c",
      "copy",
      "-metadata",
      "creation_time=2020-01-16T20:03:17Z",
      scan,
    ]);
  const tags = JSON.parse(
    execFileSync(
      "ffprobe",
      [
        "-v",
        "error",
        "-show_entries",
        "format_tags=creation_time:stream=codec_type",
        "-of",
        "json",
        scan,
      ],
      { encoding: "utf8" },
    ),
  );
  expect(tags.streams).toEqual([{ codec_type: "video" }]);
  expect(tags.format.tags.creation_time).toMatch(/^2020-/);

  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page
    .getByLabel("Nombre del proyecto")
    .fill("Notas de una copia digital");
  await page.getByLabel("Seleccionar archivos").setInputFiles(scan);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel("Duración en segundos").fill("3");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  await expect(
    page.getByRole("region", { name: "Historias del álbum" }),
  ).toBeVisible({ timeout: 90000 });
  await page.getByRole("link", { name: "Clips" }).click();
  await page.getByText("Recuerdos entre años").click();
  const add = page.getByRole("button", { name: "Añadir nota" });
  await add.focus();
  await add.press("Enter");
  const form = page.locator("form.yearNote");
  const precision = form.getByRole("combobox", {
    name: "Precisión de la fecha",
    exact: true,
  });
  const originals = form.getByRole("combobox", {
    name: "Original",
    exact: true,
  });
  const sourceHash = await originals.inputValue();
  await expect(form.getByLabel("Año", { exact: true })).toHaveValue("");
  await expect(form.getByLabel("Mes", { exact: true })).toHaveValue("");
  await expect(form).not.toContainText("2020");
  await expect(precision).toBeFocused();
  await page.setViewportSize({ width: 320, height: 760 });
  await precision.press("End");
  await expect(precision).toHaveValue("interval");
  await expect(form.getByLabel("Mes", { exact: true })).toHaveCount(0);
  await page.keyboard.press("Tab");
  const from = form.getByLabel("Año inicial");
  await expect(from).toBeFocused();
  await page.keyboard.type("1925");
  await page.keyboard.press("Tab");
  const to = form.getByLabel("Año final");
  await expect(to).toBeFocused();
  await page.keyboard.type("1924");
  await expect(to).toHaveAttribute("aria-invalid", "true");
  await to.press("Enter");
  await expect(
    form.getByText("El año final debe ser posterior al inicial."),
  ).toBeVisible();
  await expect(
    page.getByText("0 notas privadas", { exact: false }),
  ).toBeVisible();
  await to.press("ControlOrMeta+a");
  await page.keyboard.type("1927");
  await page.keyboard.press("Tab");
  const event = form.getByLabel("Evento", { exact: true });
  await expect(event).toBeFocused();
  await page.keyboard.type("Baile en la plaza");
  const evidence = form.getByLabel(/Fuente de la fecha/);
  const source =
    "Catálogo: probablemente entre 1925 y 1927, dentro de un periodo más amplio (1900–1942). Posiblemente en Irlanda.";
  await event.press("Tab"); // Tema
  await page.keyboard.press("Tab"); // Lugar confirmado
  await page.keyboard.press("Tab");
  await expect(evidence).toBeFocused();
  await evidence.fill(source);
  await evidence.press("Tab"); // Excluir
  await page.keyboard.press("Tab");
  const save = form.getByRole("button", { name: "Guardar nota" });
  await expect(save).toBeFocused();
  await save.press("Enter");
  const saved = form.getByText(
    "Fecha guardada · Probablemente entre 1925 y 1927",
  );
  await expect(saved).toBeVisible();
  await expect(form.getByLabel("Lugar confirmado")).toHaveValue("");
  await expect(
    page.getByRole("region", { name: "Historia sugerida" }),
  ).toHaveCount(0);
  await expect(page.getByText("Comparar un evento entre álbumes")).toHaveCount(
    0,
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await form.screenshot({ path: testInfo.outputPath("interval-320.png") });
  await page.setViewportSize({ width: 1280, height: 800 });
  await form.screenshot({ path: testInfo.outputPath("interval-1280.png") });

  const copy = page.waitForEvent("download");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Descargar notas" }).click();
  const json = readFileSync(await (await copy).path(), "utf8");
  expect(JSON.parse(json)).toEqual({
    version: 1,
    entries: [
      {
        sourceHash,
        year: { from: 1925, to: 1927 },
        event: "Baile en la plaza",
        evidence: source,
      },
    ],
  });
  const url = new URL(page.url());
  url.hash = "nota-" + sourceHash;
  await page.goto(url.href);
  await page.reload();
  await expect(saved).toBeVisible();
  await expect(evidence).toHaveValue(source);
  await precision.selectOption("single");
  await expect(form.getByLabel("Año", { exact: true })).toHaveValue("");
  await form.getByRole("button", { name: "Descartar borrador" }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await form.getByRole("button", { name: "Eliminar nota" }).click();
  await expect(saved).toHaveCount(0);
  await page.getByLabel("Importar notas").setInputFiles({
    name: "notas.json",
    mimeType: "application/json",
    buffer: Buffer.from(json),
  });
  await expect(saved).toBeVisible();
  await expect(evidence).toHaveValue(source);
});
