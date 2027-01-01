import { expect, test } from "@playwright/test";
import { join } from "node:path";

test("hear the quiet return, undo it and compare the same entrance against the saved mix", async ({
  page,
}) => {
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  await page.route("**/api/media/demo/proxy", async (route) =>
    route.fulfill({
      path: join(IMPORT_ROOT, "Prueba", "B.mp4"),
      contentType: "video/mp4",
    }),
  );
  await page.route("**/api/media/demo/piano", async (route) =>
    route.fulfill({
      path: "public/music/walzer-tender.m4a",
      contentType: "audio/mp4",
    }),
  );
  await page.goto("/");
  await page.evaluate(
    async (entry) => (await import(entry)).mount(),
    "/tests/quiet-return-screen.tsx",
  );
  const bench = page.locator(".bench");
  await bench.getByText("Ajuste fino y sonido de la toma").click();
  const option = bench.getByRole("checkbox", {
    name: "Suavizar la vuelta de la música",
  });
  await expect(option).not.toBeChecked({ timeout: 3000 });
  await option.check();
  await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect(option).not.toBeChecked();
  await option.check();
  await bench
    .getByRole("button", { name: "Escuchar la primera vuelta" })
    .click();
  await expect
    .poll(
      () =>
        bench
          .locator(".rush audio")
          .evaluate((a: HTMLAudioElement) => (a.paused ? 0 : a.volume)),
      { timeout: 3000, intervals: [30] },
    )
    .toBeCloseTo(0.32, 5);
  await bench.getByLabel("Pausar montaje").click();
  await bench.getByRole("button", { name: "Guardar y exportar" }).click();
  await page.getByText(/Comparar cortes y sonido/).click();
  const compare = page.getByRole("region", { name: "Comparación de montaje" });
  await expect(compare.getByLabel("Posición del montaje")).toHaveValue("30");
  await expect(compare).toContainText("Vuelta suave de la música");
  await expect(compare.locator("video")).toHaveJSProperty("muted", false);
  await expect(compare.locator(".rush audio")).toHaveJSProperty("muted", true);
  await compare.getByRole("button", { name: "Versión guardada" }).click();
  await expect(compare.getByLabel("Posición del montaje")).toHaveValue("30");
  await expect(compare).not.toContainText("Vuelta suave de la música");
  await compare.getByLabel("Reproducir montaje").click();
  await expect
    .poll(
      () =>
        compare
          .locator(".rush audio")
          .evaluate((a: HTMLAudioElement) =>
            a.muted || a.paused ? 0 : a.volume,
          ),
      { timeout: 4000, intervals: [30] },
    )
    .toBeCloseTo(0.8, 5);
});
