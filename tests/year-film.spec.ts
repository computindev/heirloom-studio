import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";
import { readdirSync, renameSync } from "node:fs";
import { cameraJpeg } from "./year-capture-fixture";

function examplePhotos() {
  const files = [1939, 1934].map((year, i) => ({
    name: "Prueba" + i + ".jpg",
    mimeType: "image/jpeg",
    buffer: cameraJpeg(
      year + ":05:10 09:12:00",
      0x9003,
      execFileSync("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "smptebars=s=320x180",
        "-vf",
        "hue=h=" + (40 + i * 150),
        "-frames:v",
        "1",
        "-threads",
        "1",
        "-f",
        "mjpeg",
        "-",
      ]),
    ),
  }));
  return files;
}

test("las preguntas de lugar abren el cuaderno sin perder los borradores", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  await context.route("**/*", (route) =>
    new URL(route.request().url()).hostname === "127.0.0.1"
      ? route.continue()
      : route.abort(),
  );
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("El sitio");
  await page.getByLabel("Seleccionar archivos").setInputFiles(examplePhotos());
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByText("Crear montaje").click();
  await expect(page.getByText("Editar montaje")).toBeVisible({
    timeout: 90000,
  });
  await page.getByRole("link", { name: "Montaje", exact: true }).click();
  const director = page.getByRole("button", { name: "Hablar con el director" });
  await director.click();
  const chat = page.getByRole("dialog", { name: "El sitio" });
  const message = chat.getByLabel("Mensaje para el director");
  const send = chat.getByRole("button", { name: "Enviar al director" });
  await message.fill("Título: La salida");
  await send.click();
  await expect(chat.getByText("Título · La salida")).toBeVisible();
  const stage = chat.getByRole("button", { name: "Pasar a revisión" });
  await expect(stage).toBeEnabled();
  await chat
    .getByRole("combobox", { name: "Director", exact: true })
    .selectOption("openai");
  await expect(chat.getByText(/Configura la clave/)).toBeVisible();
  const posts: string[] = [];
  page.on("request", (request) => {
    if (request.method() === "POST") posts.push(request.url());
  });
  await message.fill("Show how this place has changed over the years.");
  await message.press("Enter");
  const english = chat.getByRole("link", {
    name: "Compare places across years (opens in a new tab)",
  });
  await expect(english).toHaveAttribute("href", /\/catalog#lugares$/);
  await expect(chat.getByText("Título · La salida")).toBeVisible();
  await expect(stage).toBeEnabled();
  expect(context.pages()).toHaveLength(1);
  expect(posts).toEqual([]);
  const [notebook] = await Promise.all([
    page.waitForEvent("popup"),
    english.press("Enter"),
  ]);
  await expect(notebook).toHaveURL(/\/catalog#lugares$/);
  await expect(notebook.locator("#recuerdos > summary")).toBeFocused();
  await expect(notebook.getByText(/Para comparar un lugar/)).toBeVisible();
  await notebook
    .getByRole("button", { name: "Buscar fechas en mis fotos" })
    .click();
  const review = notebook.getByRole("region", {
    name: "Revisión de fechas de cámara",
  });
  await review.getByRole("checkbox", { name: /1934/ }).check();
  await review.getByRole("checkbox", { name: /1939/ }).check();
  await review
    .getByLabel("Lugar confirmado de las fotos marcadas")
    .fill("Patio de prueba");
  await review.getByRole("button", { name: "Guardar 2 notas" }).click();
  await expect(
    notebook.getByRole("heading", { name: "Patio de prueba" }),
  ).toBeVisible();
  await notebook.close();

  await chat.getByRole("button", { name: "Cerrar director" }).click();
  await page.getByText("Color, fundidos y títulos").click();
  const title = page.getByLabel("Título", { exact: true });
  await title.fill("Montaje en curso");
  await expect(page.getByText(/Borrador en esta pestaña/)).toBeVisible();
  await director.click();
  await expect(chat.getByText(/Guarda o descarta tu borrador/)).toBeVisible();
  await message.fill("Muéstrame cómo ha cambiado este lugar con los años.");
  await send.click();
  const spanish = chat.getByRole("link", {
    name: "Comparar lugares entre años (abre en otra pestaña)",
  });
  await expect(spanish).toHaveAttribute("href", /\/catalog#lugares$/);
  await expect(chat).not.toContainText("Patio de prueba");
  const [comparison] = await Promise.all([
    page.waitForEvent("popup"),
    spanish.click(),
  ]);
  await expect(
    comparison.getByRole("heading", { name: "Patio de prueba" }),
  ).toBeVisible();
  await expect(
    comparison.getByRole("link", { name: "Ver todas las ideas" }),
  ).toBeVisible();
  await comparison.close();
  await chat.getByRole("button", { name: "Cerrar director" }).click();
  await expect(title).toHaveValue("Montaje en curso");
  await expect(page.getByText(/Borrador en esta pestaña/)).toBeVisible();
  await expect(page).toHaveURL(/\/director$/);
  expect(posts).toEqual([]);
});

test("dos fotos documentadas se comparan antes de aprobar una versión sin títulos privados", async ({
  page,
}) => {
  test.setTimeout(240000);
  const files = examplePhotos();
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Película de prueba");
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByText("Crear montaje").click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+\/?$/);
  await expect(page.getByText("Editar montaje")).toBeVisible({
    timeout: 90000,
  });
  await page.getByRole("link", { name: "Clips" }).click();
  const notebook = page.getByText("Recuerdos entre años", { exact: true });
  await notebook.click();
  await page
    .getByRole("button", { name: "Buscar fechas en mis fotos" })
    .click();
  const dates = page.getByRole("region", {
    name: "Revisión de fechas de cámara",
  });
  await dates.getByRole("checkbox", { name: /1934/ }).check();
  await dates.getByRole("checkbox", { name: /1939/ }).check();
  await dates
    .getByLabel("Evento de las fotos marcadas")
    .fill("Cumpleaños ficticio");
  await dates.getByRole("button", { name: "Guardar 2 notas" }).click();
  const proposal = page.getByRole("region", { name: "Propuesta de película" });
  await expect(proposal).toContainText("2 fotos · 7,2 s");
  await expect(proposal).toContainText("Walzer");
  await expect(proposal).not.toContainText("Cumpleaños ficticio");
  const key = "heirloom:edit:" + new URL(page.url()).pathname.split("/")[2];
  await page.evaluate((key) => sessionStorage.setItem(key, "pending"), key);
  await page.reload();
  await notebook.click();
  await expect(page.getByText(/Hay un borrador pendiente/)).toBeVisible();
  await expect(proposal).toHaveCount(0);
  expect(await page.evaluate((key) => sessionStorage.getItem(key), key)).toBe(
    "pending",
  );
  await page.evaluate((key) => sessionStorage.removeItem(key), key);
  await page.reload();
  await notebook.click();
  const approve = proposal.getByRole("button", { name: "Aprobar y exportar" });
  const compare = proposal.getByText(/Comparar cortes y sonido/);
  await expect(approve).toHaveCount(0);
  await compare.click();
  await expect(approve).toBeVisible();
  await proposal.getByRole("button", { name: "Versión guardada" }).click();
  await expect(proposal).toContainText("6.0 s");
  await expect(approve).toBeDisabled();
  await expect(proposal.getByText(/Vuelve a Propuesta/)).toBeVisible();
  await proposal.getByRole("button", { name: "Propuesta" }).click();
  await expect(proposal).toContainText("7.2 s");
  await expect(approve).toBeEnabled();
  await compare.click();
  await expect(approve).toHaveCount(0);
  await expect(page.getByText(/Versión 1/).first()).toBeVisible();
  await page.setViewportSize({ width: 375, height: 812 });
  await compare.click();
  await expect(approve).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await approve.click();
  await expect(proposal).toHaveCount(0);
  await page.getByRole("link", { name: "Ver la exportación" }).click();
  await expect(page.getByText(/216 frames/)).toBeVisible({ timeout: 90000 });
  await expect(page.getByLabel("Comparar con otra exportación")).toBeVisible();
  await expect(page.getByText("Cumpleaños ficticio")).toHaveCount(0);
});

test("una tradición puede ser la primera película sin exportar otro montaje", async ({
  page,
}) => {
  test.setTimeout(190000);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("La mesa");
  await page.getByLabel("Seleccionar archivos").setInputFiles(examplePhotos());
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  const discover = page.getByRole("link", {
    name: "Buscar recuerdos entre años",
  });
  await expect(discover).toBeVisible({ timeout: 90000 });
  await discover.click();
  await page
    .getByRole("button", { name: "Buscar fechas en mis fotos" })
    .click();
  const dates = page.getByRole("region", {
    name: "Revisión de fechas de cámara",
  });
  await dates.getByRole("checkbox", { name: /1934/ }).check();
  await dates.getByRole("checkbox", { name: /1939/ }).check();
  await dates
    .getByLabel("Evento de las fotos marcadas")
    .fill("Una fuente privada");
  await dates.getByRole("button", { name: "Guardar 2 notas" }).click();
  const panel = page.getByRole("region", { name: "Propuesta de película" });
  const approve = panel.getByRole("button", { name: "Aprobar y exportar" });
  await expect(approve).toHaveCount(0);
  await panel.getByText("Probar con música").click();
  await expect(approve).toBeEnabled();
  await expect(panel.getByLabel("Posición del montaje")).toHaveAttribute(
    "max",
    "215",
  );
  await expect(
    panel.getByRole("button", { name: "Versión guardada" }),
  ).toHaveCount(0);
  await panel.getByText("Probar con música").click();
  await expect(approve).toHaveCount(0);
  await page.getByRole("link", { name: "Resumen" }).click();
  await discover.click();
  await panel.getByText("Probar con música").click();
  await panel.getByLabel("Dar más tiempo a cada foto").check();
  await expect(approve).toHaveCount(0);
  await expect(panel).toContainText("2 fotos · 12,0 s");
  await panel.getByText("Probar con música").click();
  const bar = panel.getByLabel("Posición del montaje");
  await expect(bar).toHaveAttribute("max", "359");
  await expect(panel).toContainText("1/2");
  await bar.fill("150");
  await expect(bar).toHaveValue("150");
  const proxy = panel.getByLabel("Prueba de montaje");
  await expect
    .poll(() => proxy.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeCloseTo(10 / 3, 1);
  await panel.getByLabel("Reproducir montaje").click();
  await expect(panel).toContainText("2/2");
  const music = panel.locator("audio");
  await expect
    .poll(() =>
      music.evaluate((a: HTMLAudioElement) =>
        a.paused || a.muted || !a.volume || a.ended ? 0 : a.currentTime,
      ),
    )
    .toBeGreaterThan(6.4);
  await expect(music).toHaveJSProperty("duration", 12);
  await panel.getByLabel("Pausar montaje").click();
  await bar.fill("358");
  await panel.getByLabel("Fotograma siguiente").click();
  await expect(bar).toHaveValue("359");
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const id = new URL(page.url()).pathname.split("/")[2];
  const dir = join(WORKSPACE_ROOT, id, "artifacts");
  const still = join(
    dir,
    readdirSync(dir).find((name) => name.endsWith("-still.mkv"))!,
  );
  renameSync(still, still + ".missing");
  try {
    await approve.click();
    await expect(panel.getByRole("alert")).toContainText(
      "Tu montaje no ha cambiado",
    );
    await expect(approve).toBeEnabled();
  } finally {
    renameSync(still + ".missing", still);
  }
  await approve.click();
  await page.getByRole("link", { name: "Ver la exportación" }).click();
  await expect(page.getByText(/360 frames/)).toBeVisible({ timeout: 90000 });
  await expect(page.getByText(/Versión 1/).first()).toBeVisible();
  await expect(page.getByText("Una fuente privada")).toHaveCount(0);
  await expect(page.getByLabel("Comparar con otra exportación")).toHaveCount(0);
  await page.getByRole("link", { name: "Clips" }).click();
  await page.getByText("Recuerdos entre años", { exact: true }).click();
  await panel.getByLabel("Dar más tiempo a cada foto").check();
  await expect(panel).toContainText("Ya es tu película actual");
  await expect(approve).toHaveCount(0);
});
