import { test, expect } from "@playwright/test";
test("crear, revisar, acortar, cerrar y recuperar la revisión exportada", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Recuerdos");
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByText("Crear montaje").click();
  await expect(page.getByText("Editar montaje")).toBeVisible();
  await expect(page.getByText("Reproducir", { exact: true })).toBeVisible();
  await page.getByText("Clips", { exact: true }).click();
  await expect(page.getByText("B.mp4", { exact: true })).toBeVisible();
  await page.getByText("Montaje", { exact: true }).click();
  await expect(page.locator(".cut")).toHaveCount(3);
  await page.getByText("Editar corte").first().click();
  await page.getByText("Acortar", { exact: true }).click();
  await expect(page.getByText("Versión 2")).toBeVisible();
  const url = page.url().replace("/director", "/preview");
  await page.close();
  const next = await context.newPage();
  await next.goto(url);
  await expect(next.getByText(/165 frames/)).toBeVisible();
  const href = await next.getByText("Descargar MP4").getAttribute("href");
  const r = await context.request.get(href!, {
    headers: { Range: "bytes=0-255" },
  });
  expect(r.status()).toBe(206);
  expect((await r.body()).length).toBe(256);
  expect(
    (
      await context.request.get(href!, {
        headers: { Range: "bytes=999999999-" },
      })
    ).status(),
  ).toBe(416);
  expect(
    (
      await context.request.get(href!.replace(/media\/[^/]+/, "media/foreign"))
    ).status(),
  ).toBe(404);
  await expect
    .poll(() =>
      next.locator("video").evaluate((v) => (v as HTMLVideoElement).duration),
    )
    .toBeCloseTo(5.5, 1);
});
