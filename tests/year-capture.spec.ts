import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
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
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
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
  const scanResponse = page.waitForResponse(
    (r) => r.request().method() === "POST" && /_serverFn/.test(r.url()),
  );
  await scan.click();
  expect((await scanResponse).headers()["cache-control"]).toContain("no-store");
  await expect(review.getByRole("checkbox")).toHaveCount(3);
  await expect(
    review.getByText("Mismo día y mes en distintos años"),
  ).toBeVisible();
  await review.getByRole("checkbox", { name: /2000/ }).check();
  await review.getByRole("button", { name: "Cerrar revisión" }).click();
  await expect(page.getByText(/0 notas privadas/)).toBeVisible();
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
  await expect(page.getByText(/2 notas privadas/)).toBeVisible();
  await expect(review).toHaveCount(0);
  await scan.click();
  await expect(review.getByRole("checkbox")).toHaveCount(1);
});
