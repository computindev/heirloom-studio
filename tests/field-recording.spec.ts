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
test("una toma vertical breve permite elegir su sonido sin escuchar antes de decidir", async ({
  page,
}, info) => {
  test.setTimeout(140000);
  const input = info.outputPath("La orilla.webm");
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=olive:s=180x320:r=30:d=7.2",
    "-f",
    "lavfi",
    "-i",
    "anoisesrc=amplitude=0.031:sample_rate=48000:seed=392:duration=7.2",
    "-c:v",
    "libvpx-vp9",
    "-speed",
    "7",
    "-threads",
    "1",
    "-c:a",
    "libopus",
    input,
  ]);
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const requested: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("moment=")) requested.push(r.url());
  });
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/");
  await button("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Un instante");
  await page.getByLabel("Seleccionar archivos").setInputFiles(input);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Formato de salida").selectOption("portrait");
  await page.getByLabel("Pista musical").selectOption("walzer-memory");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await button("Descubrir historias").click();
  const listen = button("Escuchar el ambiente");
  await expect(listen).toBeVisible({ timeout: 70000 });
  await expect(listen).toHaveAccessibleDescription(/Puede incluir voces/);
  await expect(button("Con música")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("1 tramo continuo de vídeo")).toBeVisible();
  await expect(page.getByText(/3 planos de vídeo/)).toHaveCount(0);
  const picker = page.getByRole("region", { name: "Historias del álbum" });
  const width = (selector: string) =>
    picker
      .locator(selector)
      .evaluate((video) => video.getBoundingClientRect().width);
  // The three acts here are technical boundaries in a single take. A
  // repeat should play the entire take, including the final seconds.
  const monitor = picker.locator(".monitor");
  await expect(monitor).not.toContainText("1/3");
  await button("Repetir toma").click();
  await button("Reproducir montaje").click();
  await expect
    .poll(
      () =>
        monitor
          .locator("video")
          .evaluate((v: HTMLVideoElement) => v.currentTime),
      { timeout: 8500 },
    )
    .toBeGreaterThan(4.2);
  await button("Pausar montaje").click();
  const scoreWidth = await width(".monitor");
  expect(requested).toHaveLength(0);
  await listen.click();
  const v = picker.locator(".storyExcerpt video");
  await expect(v).toHaveAttribute("src", /^blob:/, { timeout: 20000 });
  await expect
    .poll(() => v.evaluate((el: HTMLVideoElement) => el.currentTime))
    .toBeGreaterThan(0.08);
  const dim = await v.evaluate((video: HTMLVideoElement) => [
    video.clientWidth,
    video.clientHeight,
    video.videoWidth,
    video.videoHeight,
  ]);
  expect(Math.abs(dim[0] - scoreWidth)).toBeLessThanOrEqual(1);
  expect(dim[1]).toBeGreaterThan(dim[0] * 1.7);
  expect(dim[3]).toBeGreaterThan(dim[2]);
  const wind = page.getByRole("checkbox", { name: "Reducir viento" });
  await expect(wind).not.toBeChecked();
  const qs = new URL(requested[0]).searchParams;
  expect(qs.get("wind")).toBe("0");
  await v.evaluate((video: HTMLVideoElement) => {
    video.pause();
    video.currentTime = 2.5;
    video.muted = true;
    video.volume = 0.15;
    video.playbackRate = 0.8;
  });
  await expect
    .poll(() => v.evaluate((video: HTMLVideoElement) => video.seeking))
    .toBe(false);
  const first = await v.elementHandle();
  const dir = join(WORKSPACE_ROOT, new URL(page.url()).pathname.split("/")[2]);
  const read = (): Project =>
    JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const clip = read().catalog!.clips[0];
  // The verified listening pair is sufficient if the full-size movie is offline.
  const offline = join(dir, "artifacts", clip.clipId + ".mov");
  renameSync(offline, offline + ".absent");
  try {
    await expect(v).toHaveJSProperty("paused", true);
    await expect(v).toHaveJSProperty("currentTime", 2.5);
    await wind.check();
    await expect(button("Crear esta película")).toBeEnabled({ timeout: 20000 });
    await expect(v).toHaveJSProperty("paused", true);
    await expect(v).toHaveJSProperty("volume", 0.15);
    await expect(v).toHaveJSProperty("muted", true);
    await expect(v).toHaveJSProperty("playbackRate", 0.8);
    await expect
      .poll(() => v.evaluate((v: HTMLVideoElement) => v.currentTime), {
        timeout: 2500,
      })
      .toBeCloseTo(2.5, 1);
    await wind.uncheck();
    await expect(v).toHaveAttribute("src", /^blob:/, { timeout: 20000 });
  } finally {
    renameSync(offline + ".absent", offline);
  }
  // A missing approved microphone must not fall back to the proxy's soundtrack.
  const wav = join(dir, "artifacts", clip.clipId + ".wav");
  renameSync(wav, wav + ".absent");
  try {
    await wind.check();
    await expect(picker.getByRole("alert")).toContainText(/menos viento/);
    await expect(button("Crear esta película")).toBeDisabled();
  } finally {
    renameSync(wav + ".absent", wav);
  }
  await button("Reintentar fragmento").click();
  await expect(v).toHaveAttribute("src", /^blob:/, { timeout: 20000 });
  await expect
    .poll(() => v.evaluate((el: HTMLVideoElement) => el.currentTime))
    .toBeGreaterThan(0.1);
  expect(await first!.evaluate((v) => (v as HTMLVideoElement).paused)).toBe(
    true,
  );
  const second = new URL(requested.at(-1)!);
  expect(second.searchParams.get("wind")).toBe("1");
  second.searchParams.set("to", "179");
  expect((await page.request.get(second.href)).ok()).toBe(false);
  await expect(button("Crear esta película")).toBeEnabled();
  expect([qs.get("from"), qs.get("to")]).toEqual(["0", "180"]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await button("Crear esta película").click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 65000 });
  const saved: Project = JSON.parse(
    readFileSync(
      join(
        WORKSPACE_ROOT,
        new URL(page.url()).pathname.split("/")[2],
        "manifest.json",
      ),
      "utf8",
    ),
  );
  expect(saved.chosenStory).toBe("ambience");
  expect(saved.finish?.reduceWind).toBe(true);
  expect(
    saved.edl?.acts.flat().every((c) => c.keepOriginalAudio && c.muteMusic),
  ).toBe(true);
  expect(saved.qa?.final).toMatchObject({
    passed: true,
    width: 1080,
    height: 1920,
    frames: 180,
    hasAudio: true,
  });
  await page.getByText("Montaje", { exact: true }).click();
  await page
    .getByText("Ajuste fino y sonido de la toma", { exact: true })
    .click();
  await expect(wind).toBeChecked();
  const video = page.locator(".bench .monitor video");
  await expect(video).toHaveAttribute("src", /^blob:/, { timeout: 20000 });
  await button("Reproducir montaje").click();
  const time = () => video.evaluate((e: HTMLVideoElement) => e.currentTime);
  await expect.poll(time).toBeGreaterThan(0.55);
  await button("Pausar montaje").click();
  const was = await time();
  await wind.uncheck();
  await expect.poll(time, { timeout: 15000 }).toBeCloseTo(was, 0);
  await expect(video).toHaveJSProperty("paused", true);
  await button("Deshacer").click();
  await expect(wind).toBeChecked();
  await button("Rehacer").click();
  await expect(wind).not.toBeChecked();
  await expect(button("Guardar y exportar")).toBeEnabled();
});
