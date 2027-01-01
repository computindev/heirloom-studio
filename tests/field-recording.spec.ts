import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("volver del primer fallo, probar el ambiente y guardar el tramo elegido sin volver a importar", async ({
  page,
}, info) => {
  test.setTimeout(190000);
  const input = info.outputPath("El agua.mp4");
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=teal:s=320x180:r=30:d=32",
    "-f",
    "lavfi",
    "-i",
    "anoisesrc=amplitude=0.028:sample_rate=48000:seed=10:duration=32",
    "-threads",
    "1",
    input,
  ]);
  const imports: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/import") imports.push(r.url());
  });
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.setViewportSize({ width: 320, height: 650 });
  await page.goto("/");
  await button("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("El agua");
  await page.getByLabel("Seleccionar archivos").setInputFiles(input);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("8");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await button("Descubrir historias").click();
  const listen = button("Escuchar el ambiente");
  await expect(listen).toBeVisible({ timeout: 90000 });
  const id = new URL(page.url()).pathname.split("/")[2];
  const dir = join(WORKSPACE_ROOT, id);
  const read = (): Project =>
    JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const before = read();
  const offered = before.stories!.find((s) => s.kind === "ambience")!;
  await expect(button("Tal como llegó")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(listen).toHaveAccessibleDescription(/Puede incluir voces/);
  const audition = page
    .getByRole("figure", { name: "Fragmento de la grabación original" })
    .locator("video");
  await expect(audition).toHaveCount(0);
  // Only the normalized full-size picture disappears. No other project
  // reads this test's file. The local proxy and original stay available.
  const movie = join(dir, "artifacts", offered.soundExcerpt!.clipId + ".mov");
  renameSync(movie, movie + ".absent");
  try {
    await button("Crear esta película").click();
    await expect(button("Elegir otra historia")).toBeEnabled({
      timeout: 90000,
    });
    await expect(button("Reintentar")).toBeEnabled();
    await page.reload();
    await button("Elegir otra historia").click();
    await expect(listen).toBeVisible();
  } finally {
    renameSync(movie + ".absent", movie);
  }
  const reopened = read();
  expect(reopened.revision).toBe(before.revision + 1);
  expect(reopened.stories!.map((s) => s.id)).toEqual(
    before.stories!.map((s) => s.id),
  );
  expect(reopened.edl).toBeUndefined();
  expect(reopened.output).toBeUndefined();
  await listen.press("Enter");
  await expect(audition).toHaveAttribute("src", /^blob:/);
  await expect(audition).toHaveJSProperty("muted", false);
  await expect
    .poll(() => audition.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0.1);
  const previous = await audition.elementHandle();
  await button("Tal como llegó").click();
  expect(await previous!.evaluate((v) => (v as HTMLVideoElement).paused)).toBe(
    true,
  );
  await listen.click();
  await expect(audition).toHaveAttribute("src", /^blob:/);
  await expect(page.getByText("1 tramo continuo de vídeo")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await button("Crear esta película").click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 90000 });
  const saved = read();
  expect(saved.edl!.acts).toEqual(offered.edl.acts);
  expect(saved.chosenStory).toBe("ambience");
  expect(saved.qa?.final).toMatchObject({
    passed: true,
    frames: 240,
    hasAudio: true,
  });
  expect(saved.firstStoryExport).toBeUndefined();
  expect(imports).toHaveLength(1);
});
