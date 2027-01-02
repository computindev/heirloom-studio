import { expect, test } from "@playwright/test";
import { join } from "node:path";
import { captionProject } from "./caption-project";

test("mark a laugh through an act boundary, listen to its original track, undo and compare", async ({
  page,
}) => {
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const p = captionProject();
  p.musicFrames = 120;
  p.grid = {
    musicHash: "piano",
    method: "none",
    beats: [],
    onsets: [],
    confidence: null,
  };
  await page.route("**/api/media/demo/proxy", (r) =>
    r.fulfill({
      path: join(IMPORT_ROOT, "Prueba", "B.mp4"),
      contentType: "video/mp4",
    }),
  );
  await page.route("**/api/media/demo/piano", (r) =>
    r.fulfill({
      path: "public/music/walzer-tender.m4a",
      contentType: "audio/mp4",
    }),
  );
  await page.route("**/api/media/demo/proxy?micIn=**", (r) =>
    r.fulfill({ json: { audible: true } }),
  );
  await page.goto("/");
  await page.evaluate(async ({ entry, p }) => (await import(entry)).mount(p), {
    entry: "/tests/quiet-return-screen.tsx",
    p,
  });
  const bench = page.locator(".bench");
  const position = bench.getByLabel("Posición del montaje");
  await position.fill("60");
  await bench.getByText("Ajuste fino y sonido de la toma").click();
  await bench.getByText("Pausar la música en un fragmento").click();
  await bench.getByRole("button", { name: "Marcar inicio" }).click();
  await position.fill("100");
  await bench.getByRole("button", { name: "Pausar hasta aquí" }).click();
  await expect(
    bench.getByRole("status").filter({ hasText: "1.4 s sin música" }),
  ).toBeVisible();
  const play = bench.getByRole("button", {
    name: "Escuchar la pausa con contexto",
  });
  await play.click();
  await expect
    .poll(
      () =>
        bench
          .locator(".rush audio")
          .evaluate((a: HTMLAudioElement) => !a.paused && a.volume === 0),
      { timeout: 8500, intervals: [40] },
    )
    .toBe(true);
  await expect(bench.locator(".rush video")).toHaveJSProperty("muted", false);
  await bench.getByLabel("Pausar montaje").click();
  await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect(play).toHaveCount(0);
  await bench.getByRole("button", { name: "Rehacer", exact: true }).click();
  await expect(play).toBeVisible();
  await bench
    .getByRole("button", { name: "Quitar pausa del fragmento" })
    .click();
  await expect(play).toHaveCount(0);
  await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
  await bench.getByRole("button", { name: "Guardar y exportar" }).click();
  await page.getByText(/Comparar cortes y sonido/).click();
  const compare = page.getByRole("region", { name: "Comparación de montaje" });
  await expect(compare.getByLabel("Posición del montaje")).toHaveValue("60");
  await expect(compare).toContainText("Música con pausa");
  await compare.getByRole("button", { name: "Versión guardada" }).click();
  await expect(compare.getByLabel("Posición del montaje")).toHaveValue("60");
  await expect(compare).toContainText("Con música");
});

test("the words and pin describe the music that the audience will actually hear", async ({
  page,
}) => {
  const p = captionProject([
    { inFrame: 40, outFrame: 74, text: "Te quiero, mamá.", intent: "tender" },
    { inFrame: 80, outFrame: 105, text: "Y yo también.", intent: "tender" },
  ]);
  p.interpretDialogue = true;
  const acts = p.edl!.acts;
  p.edl = {
    ...p.edl!,
    acts: [
      acts[0],
      [{ ...acts[1][0], muteMusic: true }],
      [{ ...acts[2][0], muteMusic: true }],
    ],
  };
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await page.evaluate(async ({ entry, p }) => (await import(entry)).mount(p), {
    entry: "/tests/quiet-return-screen.tsx",
    p,
  });
  const bench = page.locator(".bench");
  const position = bench.getByLabel("Posición del montaje");
  const click = async (name: string) =>
    bench.getByRole("button", { name, exact: true }).click();
  const cue = bench.locator(".cueMix");
  await position.fill("50");
  await bench.getByText("Ajuste fino y sonido de la toma").click();
  await bench.getByText("Pausar la música en un fragmento").click();
  await expect(
    bench.getByText(/Toda la grabación está sin música/),
  ).toBeVisible({ timeout: 5000 });
  await expect(
    bench.getByRole("button", { name: "Marcar inicio" }),
  ).toHaveCount(0);
  await click("Música en toma 2");
  await expect(cue).toHaveText("Voz con pausa musical");
  await expect(bench.getByText(/Hay tomas sin música/)).toBeVisible();
  await click("Música en toma 3");
  await expect(cue).toHaveText("Voz + Pista propia");
  await position.fill("50");
  await click("Marcar inicio");
  await position.fill("114");
  await click("Pausar hasta aquí");
  await expect(cue).toHaveText("Solo voz y ambiente");
  await click("Proteger esta toma");
  await expect(bench.locator(".keptPosition")).toContainText(
    "pausa parcial de música",
  );
  await click("Música en toma 2");
  await click("Música en toma 3");
  await expect(
    bench.getByText(/Toda la grabación está sin música/),
  ).toBeVisible({ timeout: 5000 });
  await expect(bench.getByText(/La pausa guardada volverá/)).toBeVisible();
  await expect(
    bench.getByRole("button", { name: "Escuchar la pausa con contexto" }),
  ).toHaveCount(0);
  await expect(
    bench.getByRole("button", { name: "Guardar y exportar" }),
  ).toBeDisabled();
  await click("Deshacer");
  await click("Deshacer");
  await expect(
    bench.getByRole("button", { name: "Guardar y exportar" }),
  ).toBeEnabled();
});
