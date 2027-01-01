import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import { basename, join } from "node:path";
import { cameraJpeg } from "./year-capture-fixture";

test("revisar fechas de cámara y guardar solo las fotos elegidas", async ({
  page,
}) => {
  const jpg = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "smptebars=s=320x180",
    "-frames:v",
    "1",
    "-threads",
    "1",
    "-f",
    "mjpeg",
    "-",
  ]);
  const dates = [
    "2000:05:12 10:35:14",
    "2006:05:12 10:31:16",
    "2012:05:12 12:32:00",
    "2013:02:29 12:00:00",
  ];
  const files = dates.map((stamp, i) => ({
    name: "Imagen" + i + ".jpg",
    mimeType: "image/jpeg",
    buffer: cameraJpeg(stamp, 0x9003, jpg),
  }));
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Fechas de prueba");
  const upload = page.waitForResponse(
    (r) => r.url().endsWith("/api/import") && r.ok(),
  );
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  const { folderId } = await (await upload).json();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  await expect(
    page.getByRole("region", { name: "Historias del álbum" }),
  ).toBeVisible({ timeout: 90000 });
  await page.getByRole("link", { name: "Clips" }).click();
  await page.getByText("Recuerdos entre años").click();
  const scan = page.getByRole("button", { name: "Buscar fechas en mis fotos" });
  const review = page.getByRole("region", {
    name: "Revisión de fechas de cámara",
  });
  await expect(review).toHaveCount(0);
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const album = readdirSync(IMPORT_ROOT).find(
    (name) =>
      createHash("sha256").update(JSON.stringify(name)).digest("hex") ===
      folderId,
  );
  const source = join(IMPORT_ROOT, album!);
  const detached = join(IMPORT_ROOT, ".offline-" + album);
  renameSync(source, detached);
  try {
    await scan.click();
    await expect(
      page.getByText(/No se pudo abrir la carpeta de originales/),
    ).toBeVisible();
    await expect(review).toHaveCount(0);
    await page.getByRole("button", { name: "Añadir nota a mano" }).click();
    await page
      .getByRole("combobox", { name: "Original", exact: true })
      .selectOption(createHash("sha256").update(files[3].buffer).digest("hex"));
    await page.getByLabel("Año", { exact: true }).fill("2013");
    await page
      .getByLabel("Evento", { exact: true })
      .fill("Fecha comprobada a mano");
    await page.getByLabel(/Fuente de la fecha/).fill("Álbum de prueba");
    await page
      .getByRole("button", { name: "Guardar nota", exact: true })
      .click();
    await expect(page.getByText(/1 nota privada/)).toBeVisible();
  } finally {
    renameSync(detached, source);
  }
  const scanResponse = page.waitForResponse(
    (r) => r.request().method() === "POST" && /_serverFn/.test(r.url()),
  );
  await page.getByRole("button", { name: "Reintentar búsqueda" }).click();
  expect((await scanResponse).headers()["cache-control"]).toContain("no-store");
  await expect(review.getByRole("checkbox")).toHaveCount(3);
  await expect(
    review.getByText("Mismo día y mes en distintos años"),
  ).toBeVisible();
  await review.getByRole("checkbox", { name: /2000/ }).check();
  await review.getByRole("button", { name: "Cerrar revisión" }).click();
  await expect(page.getByText(/1 nota privada/)).toBeVisible();
  await scan.click();
  await expect(
    review.getByRole("checkbox", { name: /2000/ }),
  ).not.toBeChecked();
  await review.getByRole("checkbox", { name: /2000/ }).check();
  await review.getByRole("checkbox", { name: /2006/ }).check();
  const save = review.getByRole("button", { name: "Guardar 2 notas" });
  await expect(save).toBeDisabled();
  await review
    .getByLabel("Evento de las fotos marcadas")
    .fill("Encuentro de prueba");
  await save.click();
  const story = page.getByRole("region", { name: "Historia sugerida" });
  await expect(story.getByRole("listitem")).toHaveCount(2);
  await expect(story).toContainText("EXIF DateTimeOriginal");
  await expect(review.getByRole("checkbox")).toHaveCount(1);
  await expect(
    review.getByRole("checkbox", { name: /2012/ }),
  ).not.toBeChecked();
  await expect(page.getByLabel(/Sugerir en Inicio/)).not.toBeChecked();
  await page.setViewportSize({ width: 375, height: 810 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await page.reload();
  await page.getByText("Recuerdos entre años").click();
  await expect(page.getByText(/3 notas privadas/)).toBeVisible();
  await expect(review).toHaveCount(0);
  await scan.click();
  await expect(review.getByRole("checkbox")).toHaveCount(1);

  await page
    .getByRole("link", { name: "Comparar un lugar entre años" })
    .click();
  await scan.click();
  await review.getByRole("checkbox", { name: /2012/ }).check();
  await review
    .getByLabel("Lugar confirmado de las fotos marcadas")
    .fill("Patio de la fuente");
  await review.getByRole("button", { name: "Guardar 1 nota" }).click();
  await expect(page.getByText(/4 notas privadas/)).toBeVisible();
  await expect(story).toHaveCount(0);
  // Someone can Tab into a field before the next paint. Opening the
  // notebook must never steal focus back during the following keystroke.
  const place = page.getByLabel("Lugar confirmado", { exact: true });
  await page
    .getByRole("button", { name: "Revisar notas" })
    .evaluate(async (button) => {
      (button as HTMLButtonElement).click();
      const field = document.querySelector<HTMLInputElement>(
        '.yearNote [name="place"]',
      )!;
      field.focus();
      await new Promise(requestAnimationFrame);
    });
  await expect(place).toBeFocused({ timeout: 1500 });
  await page
    .getByRole("combobox", { name: "Original", exact: true })
    .selectOption(createHash("sha256").update(files[3].buffer).digest("hex"));
  await place.fill("Patio de la fuente");
  await page
    .getByLabel(/Fuente de la fecha/)
    .fill("Álbum de prueba, con fecha y nombre del patio");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(story.getByRole("heading")).toHaveText("Patio de la fuente");
  await expect(story).toContainText("Lugar confirmado al revisar la foto.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );

  page.once("dialog", (dialog) => dialog.accept());
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar notas" }).click();
  const sidecar = JSON.parse(
    readFileSync(await (await download).path(), "utf8"),
  );
  expect(
    sidecar.entries.filter(
      (note: { place?: string }) => note.place === "Patio de la fuente",
    ),
  ).toHaveLength(2);
});

test("encuentra dos años tras un lote sin fechas en una carpeta mixta", async ({
  page,
}) => {
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const album = mkdtempSync(join(IMPORT_ROOT, "Fechas-"));
  const bars = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "smptebars=s=160x90",
    "-frames:v",
    "1",
    "-threads",
    "1",
    "-f",
    "mjpeg",
    "-",
  ]);
  const undated = cameraJpeg("1975:04:18 11:00:00", 0x9004, bars);
  const first = cameraJpeg("1981:04:18 11:00:00", 0x9003, bars);
  const last = cameraJpeg("1997:04:18 11:00:00", 0x9003, bars);
  for (let i = 0; i <= 460; i++) {
    const bytes = i === 230 ? first : i === 460 ? last : undated;
    writeFileSync(join(album, i.toString().padStart(3, "0") + ".jpg"), bytes);
  }
  copyFileSync(join(IMPORT_ROOT, "Prueba", "A.mp4"), join(album, "video.mp4"));
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Una visita en abril");
  await page
    .getByLabel("Carpeta de vídeos")
    .selectOption({ label: basename(album) });
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByRole("radio", { name: "Incluir fotos y vídeos" }).check();
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  await expect(
    page.getByRole("region", { name: "Historias del álbum" }),
  ).toBeVisible({ timeout: 90000 });
  await page.getByRole("link", { name: "Clips" }).click();
  await page.getByText("Recuerdos entre años").click();
  const scan = page.getByRole("button", { name: "Buscar fechas en mis fotos" });
  const review = page.getByRole("region", {
    name: "Revisión de fechas de cámara",
  });
  const more = review.getByRole("button", { name: "Buscar en más fotos" });
  const story = page.getByRole("region", { name: "Historia sugerida" });
  await scan.click();
  await expect(more).toBeVisible();
  await expect(review.getByRole("checkbox")).toHaveCount(0);
  await expect(review.getByRole("status")).toContainText("230");
  await more.click();
  const older = review.getByRole("checkbox", { name: /1981/ });
  await older.check();
  // The folder changed while the owner had an unchecked batch ahead.
  renameSync(join(album, "100.jpg"), join(album, "100b.jpg"));
  await more.click();
  await expect(
    page.getByText(/Las fotos cambiaron durante la búsqueda/),
  ).toBeVisible();
  await expect(page.getByText(/0 notas privadas/)).toBeVisible();
  await page.getByRole("button", { name: "Reintentar búsqueda" }).click();
  await more.click();
  await expect(older).not.toBeChecked();
  await older.check();
  await review
    .getByLabel("Evento de las fotos marcadas")
    .fill("La visita de abril");
  await more.click();
  await expect(more).toHaveCount(0);
  await expect(review.getByRole("status")).toContainText("461");
  await expect(older).toBeChecked();
  const newer = review.getByRole("checkbox", { name: /1997/ });
  await expect(newer).not.toBeChecked();
  await expect(page.getByText(/0 notas privadas/)).toBeVisible();
  await expect(story).toHaveCount(0);
  await expect(
    review.getByText("Mismo día y mes en distintos años"),
  ).toBeVisible();
  await newer.check();
  await review.getByRole("button", { name: "Guardar 2 notas" }).click();
  const evidence = story.getByRole("listitem");
  await expect(evidence).toHaveCount(2);
  await expect(evidence.first()).toContainText("1981");
  await expect(evidence.last()).toContainText("1997");
  await expect(evidence.last()).toContainText("EXIF DateTimeOriginal");
  await expect(page.getByLabel(/Sugerir en Inicio/)).not.toBeChecked();
  await evidence
    .last()
    .getByRole("button", { name: /Corregir/ })
    .click();
  await page.getByLabel("Año", { exact: true }).fill("1996");
  await page.getByLabel(/Fuente de la fecha/).fill("Fecha escrita al dorso");
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(evidence.last()).toContainText("1996");
  await expect(evidence.last()).toContainText("Fecha escrita al dorso");
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Eliminar nota", exact: true })
    .click();
  await expect(page.getByText(/1 nota privada/)).toBeVisible();
  await expect(story).toHaveCount(0);
  await page.reload();
  await page.getByText("Recuerdos entre años").click();
  await scan.click();
  await more.click();
  await more.click();
  await expect(review.getByRole("checkbox")).toHaveCount(1);
  await expect(newer).not.toBeChecked();
});
