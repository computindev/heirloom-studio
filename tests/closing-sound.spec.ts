import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync, renameSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("al cerrar con una foto se puede escuchar la grabación, guardarla y volver atrás", async ({
  page,
}, info) => {
  test.setTimeout(220000);
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const make = (name: string, source: string, sound = false) => {
    const file = info.outputPath(name);
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      source,
      ...(sound
        ? [
            "-f",
            "lavfi",
            "-i",
            "anoisesrc=amplitude=0.028:sample_rate=48000:seed=10:duration=15",
          ]
        : ["-frames:v", "1"]),
      "-threads",
      "1",
      file,
    ]);
    return file;
  };
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const tab = (name: string) => page.getByRole("link", { name, exact: true });
  await page.goto("/");
  await button("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Agua junto a la orilla");
  await page
    .getByLabel("Seleccionar archivos")
    .setInputFiles([
      make("A.png", "color=c=teal:s=160x90"),
      make("B.mp4", "color=c=navy:s=320x180:r=30:d=15", true),
      make("C.png", "color=c=orange:s=160x90"),
      make("D.png", "color=c=green:s=160x90"),
    ]);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("7");
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel(/Quiero elegir la historia/).check();
  await button("Descubrir historias").click();
  await button("Crear esta película").click({ timeout: 90000 });
  const id = new URL(page.url()).pathname.split("/")[2],
    dir = join(WORKSPACE_ROOT, id);
  const read = (): Project =>
    JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
  const exported = async (n: number) => {
    await expect
      .poll(() => read().output?.revision, { timeout: 85000 })
      .toBe(n);
    await expect(
      n === 1
        ? page.getByRole("heading", { name: "Listo", exact: true })
        : tab(`Ver versión ${n}`),
    ).toBeVisible({ timeout: 25000 });
  };
  await exported(1);
  await tab("Montaje").click();
  const b = page.locator(".bench");
  const get = (name: string) => b.getByRole("button", { name, exact: true });
  const shots = b.locator(".filmstrip a");
  await shots.nth(1).click();
  await b.getByText("Ajuste fino y sonido de la toma").click();
  const mic = b.getByRole("button", { name: /Sonido original/ });
  if ((await mic.getAttribute("aria-pressed")) === "false") await mic.click();
  const score = get("Música en toma 2");
  if ((await score.getAttribute("aria-pressed")) === "true")
    await score.click();
  await get("Proteger esta toma").click();
  await get("Guardar y exportar").click();
  await exported(2);
  await tab("Montaje").click();
  const p = read(),
    [a, anchor, still] = p.edl!.acts.flat();
  expect(anchor.keepOriginalAudio).toBe(true);
  const trial = b.getByRole("region", { name: "Sonido de la última foto" });
  await expect(trial).toBeVisible({ timeout: 11000 });
  await page.setViewportSize({ width: 340, height: 750 });
  const sound = join(dir, "artifacts", anchor.clipId + ".wav");
  renameSync(sound, sound + ".oculto");
  try {
    await get("Escuchar la prueba").click();
    await expect(trial.getByRole("alert")).toContainText("No pude verificar");
    await expect(trial.locator("video")).toHaveCount(0);
  } finally {
    renameSync(sound + ".oculto", sound);
  }
  expect(read().edl).toEqual(p.edl);
  await get("Escuchar el cierre actual").click();
  await expect(trial.locator("video")).toBeVisible();
  await expect(get("Usar en el borrador")).toHaveCount(0);
  await get("Cerrar prueba").click();
  await get("Escuchar la prueba").click();
  const video = trial.locator("video");
  await expect(video).toBeVisible();
  await expect(get("Usar en el borrador")).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    340,
  );
  await get("Usar en el borrador").click();
  const monitor = b.getByLabel("Prueba de montaje");
  const remove = get("Quitar la continuación y recuperar la música");
  await expect(remove).toBeVisible();
  await expect(monitor).toHaveAttribute("src", /^blob:/);
  await expect(monitor).toHaveJSProperty("muted", false);
  await get("Mover a la izquierda").click();
  await expect(b.getByRole("alert")).toContainText("quita primero");
  await expect(monitor).toHaveAttribute("src", /^blob:/);
  await expect(get("Sonido de la toma 2 · Sin música")).toBeDisabled();
  await get("Deshacer").click();
  await expect(remove).toHaveCount(0);
  await get("Rehacer").click();
  await expect(remove).toBeVisible();
  await expect(b.getByRole("alert")).toHaveCount(0);
  await remove.click();
  await expect(get("Música en toma 3")).toHaveAttribute("aria-pressed", "true");
  await get("Deshacer").click();
  await expect(remove).toBeVisible();
  await b.getByText("Continuar otro día", { exact: true }).click();
  const file = page.waitForEvent("download");
  await get("Descargar copia del borrador").click();
  await (await file).saveAs(info.outputPath("cierre.json"));
  expect(read().edl).toEqual(p.edl);
  const portable = info.outputPath("cierre.json");
  const changed = JSON.parse(readFileSync(portable, "utf8"));
  expect(changed.current.closingReview).toMatch(/^[0-9a-f]{64}$/);
  changed.current.closingReview = "2".repeat(64);
  await get("Deshacer").click();
  await expect(remove).toHaveCount(0);
  const archive = b.locator("details.privateDraft");
  const open = archive.getByLabel("Abrir una copia para revisar");
  const review = archive.getByRole("region", { name: "Revisión del borrador" });
  await open.setInputFiles({
    name: "cambio.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(changed)),
  });
  await expect(archive.getByRole("alert")).toBeVisible({ timeout: 5000 });
  await expect(review).toHaveCount(0);
  await open.setInputFiles(portable);
  await expect(review).toBeVisible();
  await review.getByText("Comparar cortes y sonido").click();
  await review.getByRole("button", { name: "Borrador del archivo" }).click();
  await expect(review.locator("video")).toHaveAttribute("src", /^blob:/);
  await review.getByRole("button", { name: "Usar como borrador" }).click();
  await expect(remove).toBeVisible();
  // A changed tab-local checkpoint is downloadable, never automatically trusted.
  await page.evaluate((id) => {
    const key = "heirloom:edit:" + id,
      good = sessionStorage.getItem(key)!;
    sessionStorage.setItem("test-intact", good);
    sessionStorage.setItem(
      key,
      JSON.stringify({ ...JSON.parse(good), closingReview: "a".repeat(64) }),
    );
  }, id);
  await page.reload();
  await expect(tab("Descargar borrador")).toBeVisible();
  await expect(get("Recuperar borrador")).toHaveCount(0);
  await page.evaluate((id) => {
    sessionStorage.setItem(
      "heirloom:edit:" + id,
      sessionStorage.getItem("test-intact")!,
    );
    sessionStorage.removeItem("test-intact");
  }, id);
  await page.reload();
  await get("Recuperar borrador").click();
  await expect(remove).toBeVisible();
  await get("Guardar y exportar").click();
  await exported(3);
  const fresh = read(),
    last = fresh.edl!.acts.flat().at(-1)!;
  expect(fresh.edl!.keptMoment).toEqual(p.edl!.keptMoment);
  expect(fresh.edl!.acts.flat().slice(0, 2)).toEqual([a, anchor]);
  expect(last).toMatchObject({
    ...still,
    muteMusic: true,
    closingSound: {
      clipId: anchor.clipId,
      inFrame: anchor.outFrame,
      outFrame: anchor.outFrame + still.outFrame - still.inFrame,
    },
  });
  expect(fresh.output?.receipt?.final.passed).toBe(true);
  const movie = (p: Project) => join(dir, "artifacts", p.output!.id);
  const digest = (p: Project, stream: string) =>
    execFileSync(
      "ffmpeg",
      [
        "-v",
        "error",
        "-i",
        movie(p),
        "-map",
        stream,
        "-c",
        "copy",
        "-f",
        "hash",
        "-",
      ],
      { encoding: "utf8" },
    );
  expect(digest(fresh, "0:v")).toEqual(digest(p, "0:v"));
  expect(digest(fresh, "0:a")).not.toEqual(digest(p, "0:a"));
  await expect(page.locator(".cut").last()).toContainText(
    "Continúa la grabación",
  );
  await tab("Resumen").click();
  await button("Actualizar catálogo").click();
  await expect.poll(() => read().run.id).not.toEqual(fresh.run.id);
  await expect
    .poll(() => read().run.status, { timeout: 55000 })
    .toEqual("succeeded");
  expect(read().edl?.acts.flat().at(-1)?.closingSound).toEqual(
    last.closingSound,
  );
  await tab("Montaje").click();
  await shots.last().click();
  await expect(monitor).toHaveAttribute("src", /^blob:/);
  await remove.click();
  await expect(get("Música en toma 3")).toHaveAttribute("aria-pressed", "true");
  const revision = read().revision;
  await get("Guardar y exportar").click();
  await exported(revision + 1);
  await page.getByText("Historial de edición").click();
  await page.getByLabel("Versión anterior").selectOption(String(revision));
  await button("Proponer versión " + revision).click();
  await page.getByText("Comparar cortes y sonido", { exact: true }).click();
  const panel = page.getByRole("region", { name: "Comparación de montaje" });
  const pick = (name: string) =>
    panel.getByRole("button", { name, exact: true }).click();
  const player = panel.locator("video");
  const passage = page.waitForRequest((r) => r.url().includes("closing="), {
    timeout: 15000,
  });
  await pick("Versión guardada");
  await pick("Propuesta");
  await expect(player).toHaveAttribute("src", /^blob:/, { timeout: 13000 });
  await expect(player).toHaveJSProperty("muted", false);
  await page.getByText("Detalle de las tomas por acto").click();
  await expect(
    page
      .locator(".proposalNotice li")
      .filter({ hasText: "Continúa la grabación" })
      .first(),
  ).toBeAttached();
  const req = await passage;
  await button("Descartar").click();
  await expect(panel).toHaveCount(0);
  const retry = await page.request.get(req.url(), {
    headers: { "X-Heirloom-Selection": req.headers()["x-heirloom-selection"] },
  });
  expect(retry.status()).toBe(404);
  expect(read().edl!.acts.flat().at(-1)?.closingSound).toBeUndefined();
});
