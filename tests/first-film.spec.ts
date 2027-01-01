import { expect, test } from "@playwright/test";
import { join } from "node:path";

test("elegir antes de crear y cambiar la foto sin perder el sonido", async ({
  page,
}) => {
  test.setTimeout(200000);
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Pasos en el bosque");
  await page
    .getByLabel("Seleccionar archivos")
    .setInputFiles([
      "public/demo/1470071459604-3b5ec3a7fe05.jpg",
      join(IMPORT_ROOT, "Prueba", "B.mp4"),
      "public/demo/1476514525535-07fb3b4ae5f1.jpg",
      "public/demo/1518837695005-2083093ee35b.jpg",
      "public/demo/1470071459604-3b5ec3a7fe05.jpg",
    ]);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("10");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  const stories = page.getByRole("region", { name: "Historias del álbum" });
  await expect(stories).toBeVisible({ timeout: 90000 });
  const copies = page.getByText(
    /Agrupamos 1 copia idéntica entre los 5 archivos/,
  );
  await expect(copies).toBeVisible();
  await expect(stories).toContainText("4 archivos distintos");
  await expect(
    page.getByRole("heading", { name: "Procesamiento" }),
  ).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Vista previa" })).toHaveCount(0);
  await expect(
    stories.getByRole("group").getByRole("button").nth(1),
  ).toBeVisible();
  await page.setViewportSize({ width: 375, height: 780 });
  const storyURL = page.url();
  await page.goto("/");
  // Another owner tab can legitimately update a project before this one
  // reopens Home. Follow the same project's story action in either layout.
  const path = new URL(storyURL).pathname;
  const hero = page
    .locator(".hero")
    .filter({ has: page.locator('a[href="' + path + '"]') });
  const tile = page.locator('a.tile[href="' + path + '"]');
  const card = hero.or(tile);
  await expect(card).toContainText("Pasos en el bosque");
  await expect(card).toContainText("3 fotos · 1 vídeo", { timeout: 5000 });
  await expect(card).not.toContainText("00:10");
  const resume = hero
    .getByRole("link", { name: "Elegir historia" })
    .or(tile.filter({ hasText: "Elige una historia" }));
  await expect(resume).toHaveAttribute("href", path);
  await resume.click();
  await expect(page).toHaveURL(storyURL);
  await stories.getByRole("group").getByRole("button").nth(1).click();
  await expect(
    stories.getByRole("group").getByRole("button").nth(1),
  ).toHaveAttribute("aria-pressed", "true");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await stories.getByRole("button", { name: "Tal como llegó" }).click();
  await stories.getByRole("button", { name: "Crear esta película" }).click();
  await expect(stories).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 90000 });
  await expect(copies).toBeVisible();
  await page.setViewportSize({ width: 1260, height: 920 });
  await page.getByRole("link", { name: "Montaje", exact: true }).click();
  const film = page.locator(".filmstrip");
  await expect(film.getByRole("link", { name: /B\.mp4/ })).toBeVisible();
  const pos = await film
    .getByRole("link")
    .evaluateAll(
      (nodes) =>
        nodes.findIndex((n) => n.getAttribute("title")?.includes("B.mp4")) + 1,
    );
  expect(pos).toBeGreaterThan(0);
  await page.getByRole("button", { name: "Hablar con el director" }).click();
  const panel = page.getByRole("dialog", { name: "Pasos en el bosque" });
  const shot = panel.getByLabel("Toma seleccionada");
  await shot.selectOption(String(pos));
  const edit = panel.getByLabel("Mensaje para el director");
  if (!(await panel.locator(".chatAlbum").count())) {
    await edit.fill("Conserva su voz");
    await edit.press("Enter");
  }
  await panel.getByText(/Elegir una foto sobre la toma/).click();
  const gallery = panel.getByRole("group", { name: "Fotos del álbum" });
  await expect(gallery.getByRole("button")).toHaveCount(3);
  const photo = gallery.getByRole("button").last();
  const index = (await photo.innerText()).split(" ").at(-1)!;
  const photoSrc = await photo.locator("img").getAttribute("src");
  await page.setViewportSize({ width: 375, height: 812 });
  await photo.click();
  await expect(edit).toHaveValue("Pon la foto " + index + " en la toma " + pos);
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await edit.press("Enter");
  await expect(
    panel.getByText(new RegExp("Foto " + index + " sobre el sonido original")),
  ).toBeVisible();
  // Sixteen status requests must not consume earlier edits or collapse
  // two intentional changes into one undo operation.
  await edit.fill("Tono cálido");
  await edit.press("Enter");
  await expect(panel.getByText("Color cálido", { exact: true })).toBeVisible();
  for (let i = 0; i < 16; i++) {
    await edit.fill("¿Cuánto dura?");
    await edit.press("Enter");
    await expect(edit).toHaveValue("");
  }
  await panel.getByRole("button", { name: "Deshacer cambio" }).click();
  await expect(panel.getByText("Color cálido", { exact: true })).toHaveCount(0);
  await expect(
    panel.getByText(new RegExp("Foto " + index + " sobre el sonido original")),
  ).toBeVisible();
  await panel.getByRole("button", { name: "Deshacer cambio" }).click();
  await panel.getByRole("button", { name: "Cerrar director" }).click();
  await page.setViewportSize({ width: 1260, height: 920 });
  await film.getByRole("link", { name: /B\.mp4/ }).click();
  await page.getByText("Ajuste fino y sonido de la toma").click();
  const source = page.getByRole("button", { name: /Sonido original/ });
  if ((await source.getAttribute("aria-pressed")) === "false")
    await source.click();
  const original = page.getByLabel("Nivel original de esta toma");
  const monitor = page.locator(".bench .monitor video").first();
  await expect(original).toHaveValue("0");
  for (const level of [6, 9]) {
    await original.selectOption(String(level));
    await expect
      .poll(() => monitor.evaluate((v) => (v as HTMLVideoElement).volume))
      .toBeCloseTo(10 ** (-level / 20), 4);
  }
  for (const level of [6, 0]) {
    await page.getByRole("button", { name: "Deshacer", exact: true }).click();
    await expect(original).toHaveValue(String(level));
    await expect
      .poll(() => monitor.evaluate((v) => (v as HTMLVideoElement).volume))
      .toBeCloseTo(10 ** (-level / 20), 4);
  }
  const choose = page.getByLabel("Foto sobre la voz", { exact: true });
  const manual = choose.getByRole("option", {
    name: new RegExp("^" + index + " ·"),
  });
  await expect(manual).toHaveCount(1);
  await choose.selectOption((await manual.getAttribute("value"))!);
  await expect(page.locator(".voicePhoto img")).toHaveAttribute(
    "src",
    photoSrc!,
  );
  await choose.selectOption({ index: 1 });
  await expect(source).toBeDisabled();
  const selected = await choose.inputValue();
  await choose.selectOption({ index: 2 });
  await expect(choose).not.toHaveValue(selected);
  await page.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect(choose).toHaveValue(selected);
  const video = page.locator(".monitor video").first();
  await expect(video).toHaveJSProperty("muted", false);
  const still = page.locator(".monitor .cutawayStill");
  await expect(still).toBeHidden();
  await page.getByRole("button", { name: "Reproducir montaje" }).click();
  await expect(still).toBeVisible();
  await page.getByRole("button", { name: "Pausar montaje" }).click();
  await expect(video).toHaveJSProperty("muted", false);
  await choose.selectOption("");
  await expect(still).toHaveCount(0);
  await expect(source).toBeEnabled();
  await expect(source).toHaveAttribute("aria-pressed", "true");
});
