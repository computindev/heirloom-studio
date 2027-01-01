import { expect, test } from "@playwright/test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("protect, audition alternatives, recover, publish and propose another local edit", async ({
  page,
}) => {
  test.setTimeout(200000);
  page.setDefaultTimeout(16000);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("La pausa");
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: "Prueba" });
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("10");
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  const ready = page.getByRole("heading", { name: "Listo", exact: true });
  await expect(ready).toBeVisible({ timeout: 90000 });
  const id = page.url().split("/projects/")[1].split("/")[0];
  const manifest = (): Project =>
    JSON.parse(
      readFileSync(
        join(
          JSON.parse(process.env.HS_TEST_ENV!).WORKSPACE_ROOT,
          id,
          "manifest.json",
        ),
        "utf8",
      ),
    );
  const first = manifest();
  await page.getByRole("link", { name: "Montaje", exact: true }).click();
  const bench = page.locator(".bench");
  const click = (name: string) =>
    bench.getByRole("button", { name, exact: true }).click();
  const strip = bench.locator(".filmstrip a");
  await strip.last().click();
  await page.getByText("Ajuste fino y sonido de la toma").click();
  const mic = bench.getByRole("button", { name: /Sonido original/ });
  if ((await mic.getAttribute("aria-pressed")) === "false") await mic.click();
  await click("Desplazar fragmento +5 f");
  await click("Música en toma 3");
  await click("Proteger esta toma");
  const position = bench.locator(".keptPosition");
  await expect(position).toContainText(
    /Original 00:00:05.*con sonido original.*sin música/,
  );
  await click("Música en toma 3");
  const save = bench.getByRole("button", { name: "Guardar y exportar" });
  await expect(save).toBeDisabled();
  await expect(bench.getByRole("alert")).toContainText("toma protegida");
  await click("Deshacer");
  await expect(save).toBeEnabled();
  await strip.first().click();
  await click("Proteger esta en su lugar");
  await expect(position).toContainText("sin sonido original");
  await click("Quitar protección");
  await expect(position).toHaveCount(0);
  await click("Deshacer");
  await click("Rehacer");
  await expect(position).toHaveCount(0);
  await click("Deshacer");
  await click("Deshacer");
  await expect(position).toContainText("Original 00:00:05");
  await page.reload();
  await click("Recuperar borrador");
  await expect(position).toContainText("Original 00:00:05");
  const times = new Set<string>();
  // The first two cuts are one continuous recording. With only one
  // other shot, putting it last is already the album order. A third
  // recipe would duplicate it or split the recording.
  const cuts = first.edl!.acts.flat();
  expect(cuts[1]).toMatchObject({
    clipId: cuts[0].clipId,
    inFrame: cuts[0].outFrame,
  });
  expect(cuts[2].clipId).not.toBe(cuts[0].clipId);
  await expect(bench.locator(".recipes > button")).toHaveCount(2);
  for (const button of ["Recuerdos", "En movimiento"]) {
    await bench
      .locator(".recipes > button")
      .filter({ hasText: button })
      .click();
    await position.getByRole("button").click();
    await expect(bench.locator(".monitor video")).toHaveJSProperty(
      "muted",
      false,
    );
    await expect(bench.locator(".rush audio")).toHaveJSProperty("muted", true);
    times.add(await position.innerText());
  }
  expect(times.size).toBe(2);
  for (const width of [1280, 375]) {
    await page.setViewportSize({ width, height: 900 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(width);
    if (process.env.QA_CAPTURES)
      await bench.screenshot({
        path: join(process.env.QA_CAPTURES, "kept-" + width + ".png"),
      });
  }
  await save.click();
  await expect(page.getByText("Versión 2", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Resumen", exact: true }).click();
  await expect(ready).toBeVisible({ timeout: 90000 });
  const saved = manifest();
  const mark = saved.edl!.keptMoment!;
  expect(mark).toMatchObject({
    inFrame: 5,
    keepOriginalAudio: true,
    muteMusic: true,
  });
  const edited = saved.edl!.acts.flat();
  expect(edited[0].clipId).toBe(mark.clipId);
  expect(
    edited
      .slice(1)
      .map(({ clipId, inFrame, outFrame }) => [clipId, inFrame, outFrame]),
  ).toEqual(
    cuts
      .slice(0, 2)
      .map(({ clipId, inFrame, outFrame }) => [clipId, inFrame, outFrame]),
  );
  expect(saved.output?.receipt?.final.passed).toBe(true);
  expect(saved.history?.[0]).toEqual(first.output);
  // The first version has a different interval and mix. It remains
  // viewable, but proposing it would break the current protection.
  await page.getByText("Historial de edición").click();
  await expect(page.getByLabel("Versión anterior")).toHaveValue("1");
  await expect(
    page.getByText(/Esta versión cambia la toma protegida/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Proponer versión 1" }),
  ).toBeDisabled();
  await expect(
    page.getByText(/reorganiza las tomas en este equipo/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Proponer otro montaje" }).click();
  await expect(
    page.getByRole("heading", { name: "Propuesta pendiente" }),
  ).toBeVisible();
  const review = manifest();
  expect(review.proposal?.keptMoment).toEqual(mark);
  expect(review.proposal?.acts).not.toEqual(saved.edl?.acts);
  expect(review.output).toEqual(saved.output);
  await page.getByText(/Comparar cortes y sonido/).click();
  const compare = page.getByRole("region", { name: "Comparación de montaje" });
  const jump = compare.getByRole("button", { name: /Ir a la toma protegida/ });
  await jump.click();
  await expect(compare.locator(".monitor video")).toHaveJSProperty(
    "muted",
    false,
  );
  await expect(compare.locator(".rush audio")).toHaveJSProperty("muted", true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
});
