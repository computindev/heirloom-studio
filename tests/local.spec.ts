import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import { once } from "node:events";
import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { libraryProof } from "../src/tv/ports";
test("crear, revisar, acortar, cerrar y recuperar la revisión exportada", async ({
  page,
  context,
}) => {
  test.setTimeout(200000);
  // Fail on the specific blocked control, not at the end of the entire
  // journey. Slow exports have their own assertion timeouts.
  context.setDefaultTimeout(20000);
  context.setDefaultNavigationTimeout(30000);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Recuerdos");
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: "Prueba" });
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByText("Crear montaje").click();
  // Wait for the new project's first export. Home can still be showing
  // the previous film's play link while navigation is in flight.
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+\/?$/);
  await expect(
    page.getByRole("heading", { name: "Recuerdos", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Editar montaje")).toBeVisible();
  await expect(page.getByText("Reproducir", { exact: true })).toBeVisible();
  await page.getByText("Clips", { exact: true }).click();
  await expect(page.getByText("B.mp4", { exact: true })).toBeVisible();
  const openClip = page.locator("button.clip").first();
  await openClip.focus();
  await page.keyboard.press("Enter");
  const clipDialog = page.getByRole("dialog");
  await expect(clipDialog).toHaveAccessibleName(/\S+/);
  await expect(clipDialog.locator("video")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(openClip).toBeFocused({ timeout: 4000 });
  await page.getByText("Montaje", { exact: true }).click();
  await expect(page.locator(".cut")).toHaveCount(3);
  await page.getByText("Editar corte").first().click();
  await expect(
    page
      .getByRole("dialog", { name: "Editar corte" })
      .getByLabel("Probar otra escena"),
  ).toBeFocused();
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
  const options = next.getByRole("dialog", { name: "Ver en TV" });
  const managerAddress =
    await test.step("rechazar otra biblioteca y abrir esta exportación en TV", async () => {
      const port = Number(process.env.STUDIO_TEST_TV_OWNER_PORT ?? "3260");
      const session = randomBytes(32).toString("hex");
      let queries = 0;
      const other = createServer((_req, res) => {
        queries++;
        res
          .writeHead(204, {
            "X-Heirloom-TV": "owner",
            "X-Heirloom-Session": session,
            "X-Heirloom-Library": libraryProof(tmpdir(), session),
          })
          .end();
      });
      other.listen(port, "127.0.0.1");
      await once(other, "listening");
      try {
        await next.getByRole("button", { name: "Ver en TV" }).click();
        await expect(options).toContainText("Versión 2");
        await expect(options).toContainText("No se pudo confirmar");
        await expect(options.getByRole("link")).toHaveCount(0);
      } finally {
        const closed = once(other, "close");
        other.close();
        other.closeAllConnections();
        await closed;
      }
      // A delayed second answer from a previous check must never displace
      // the owner's next action when the other library is no longer running.
      expect(queries).toBe(1);
      await options.getByRole("button", { name: "Volver a comprobar" }).click();
      await options
        .getByRole("button", { name: "Activar Heirloom TV" })
        .click();
      const link = options.getByRole("link", { name: "Gestionar pantallas" });
      await expect(link).toBeFocused();
      const activeHref = await link.getAttribute("href");
      await options.getByRole("button", { name: "Actualizar enlace" }).click();
      await expect(link).toBeFocused();
      await expect(link).toHaveAttribute("href", activeHref!);
      const opened = context.waitForEvent("page");
      await link.click();
      const manager = await opened;
      await expect(manager.getByText(/Desde Studio/)).toContainText(
        "Recuerdos · Versión 2",
      );
      const download = new URL(href!, next.url());
      expect(download.searchParams.get("view")).toBe("1");
      const [project, film] = download.pathname.split("/").slice(-2);
      expect(new URL(manager.url()).origin).toBe("http://127.0.0.1:" + port);
      expect(new URL(manager.url()).hash).toBe("#" + project + "/2/" + film);
      await expect(manager.getByLabel("Código de la TV")).toBeVisible();
      const [address] = manager.url().split("#");
      await manager.close();
      return address;
    });
  const present = options.getByRole("button", {
    name: "Reproducir a pantalla completa",
  });
  const movie = next.locator("video");
  // Keep a genuine refusal distinct from a normal exit by the viewer.
  await movie.evaluate((v) => {
    v.requestFullscreen = () => Promise.reject(new TypeError("denied"));
  });
  await present.click();
  await expect(options.getByRole("status")).toContainText("Pulsa el control");
  const managerLink = options.getByRole("link", {
    name: "Gestionar pantallas",
  });
  await expect(managerLink).toBeVisible();
  // Permission prompts may also outlive the dialog's close event.
  await movie.evaluate((v) => {
    v.requestFullscreen = () =>
      new Promise((_, reject) => {
        document
          .querySelector('dialog[aria-label="Ver en TV"]')!
          .addEventListener(
            "close",
            () => setTimeout(() => reject(new TypeError("denied")), 0),
            { once: true },
          );
      });
  });
  await present.click();
  await expect(options.getByRole("status")).toContainText("Pulsa el control");
  await expect(managerLink).toBeVisible();
  // Run real playback and deliver a pending play rejection on pause, as
  // happens when the user exits before Chrome resolves the first play().
  await movie.evaluate((el) => {
    const v = el as HTMLVideoElement;
    Reflect.deleteProperty(v, "requestFullscreen");
    const play = v.play.bind(v);
    v.play = () => {
      Reflect.deleteProperty(v, "play");
      return new Promise<void>((_, reject) => {
        v.addEventListener(
          "pause",
          () => {
            reject(new DOMException("play interrupted", "AbortError"));
            v.dataset.interrupted = "yes";
          },
          { once: true },
        );
        void play().catch(reject);
      });
    };
  });
  await present.click();
  await expect
    .poll(() => next.evaluate(() => document.fullscreenElement?.tagName), {
      timeout: 7000,
    })
    .toBe("VIDEO");
  await expect
    .poll(() =>
      next.locator("video").evaluate((v) => !(v as HTMLVideoElement).paused),
    )
    .toBe(true);
  await next.evaluate(() => document.exitFullscreen());
  await expect
    .poll(() => next.evaluate(() => document.fullscreenElement === null), {
      timeout: 7000,
    })
    .toBe(true);
  await expect
    .poll(() =>
      next.locator("video").evaluate((v) => (v as HTMLVideoElement).paused),
    )
    .toBe(true);
  await expect(movie).toHaveAttribute("data-interrupted", "yes");
  await expect(options).toBeHidden({ timeout: 2000 });
  const archiveFolder =
    await test.step("crear y verificar una copia privada en este equipo", async () => {
      await next.getByText("Guardar una copia privada").click();
      const backup = next.getByRole("region", { name: "Copia privada" });
      const originals = backup.getByLabel("Incluir los archivos importados");
      await expect(originals).not.toBeChecked();
      await expect(backup.getByLabel(/Incluir subtítulos/)).not.toBeChecked();
      await originals.check();
      await backup
        .getByRole("button", { name: "Crear copia en este equipo" })
        .click();
      await expect(backup.getByText("Copia verificada")).toBeVisible();
      await expect(backup).toContainText(
        /2 versiones · [0-9]+ archivos comprobados/,
      );
      await expect(backup.locator("code")).toContainText(
        /Heirloom-\d{4}-\d{2}-\d{2}-v2-/,
      );
      await next.setViewportSize({ width: 375, height: 812 });
      expect(
        await next.evaluate(() => document.documentElement.scrollWidth),
      ).toBe(375);
      await next.setViewportSize({ width: 1280, height: 720 });
      const backupPath = (await backup.locator("code").innerText())
        .split("/")
        .at(-1)!;
      return backupPath;
    });
  await test.step("recuperar sin Internet en otro proyecto y reproducir las dos películas", async () => {
    const other = await context.newPage();
    await other.setViewportSize({ width: 375, height: 812 });
    await other.goto("/");
    // The browser's Internet state does not determine access to loopback.
    await other.evaluate(() => window.dispatchEvent(new Event("offline")));
    await other.getByText("Recuperar una copia", { exact: true }).click();
    await other
      .getByLabel("Copia guardada")
      .selectOption({ label: archiveFolder });
    await expect(
      other.getByRole("region", { name: "Recuperación local" }),
    ).toContainText("Recuerdos · Versión 2");
    expect(
      await other.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    await other
      .getByRole("button", { name: "Recuperar como proyecto nuevo" })
      .click();
    const openRecovered = other.getByRole("link", {
      name: "Ver película recuperada",
    });
    await expect(openRecovered).toBeVisible();
    await openRecovered.click();
    expect(new URL(other.url()).pathname).not.toBe(new URL(url).pathname);
    await expect(
      other.getByRole("heading", { name: "Recuerdos · Recuperada" }),
    ).toBeVisible();
    await expect
      .poll(() =>
        other
          .locator("video")
          .first()
          .evaluate((v) => (v as HTMLVideoElement).duration),
      )
      .toBeCloseTo(5.5, 1);
    await other
      .getByLabel("Comparar con otra exportación")
      .selectOption({ index: 1 });
    await expect
      .poll(() =>
        other
          .locator("video")
          .last()
          .evaluate((v) => (v as HTMLVideoElement).duration),
      )
      .toBeCloseTo(6, 1);
    await other
      .getByRole("button", { name: "B · Versión 1", exact: true })
      .click();
    const previous = await other
      .getByRole("link", { name: "Descargar B · Versión 1" })
      .getAttribute("href");
    const download = new URL(previous!, other.url());
    expect(download.searchParams.get("view")).toBe("1");
    const [project, film] = download.pathname.split("/").slice(-2);
    await expect(
      other.getByRole("link", { name: "Gestionar pantallas" }),
    ).toHaveAttribute("href", managerAddress + "#" + project + "/1/" + film);
    await other.close();
  });
  await next.reload();
  await expect(next.getByText(/165 frames/)).toBeVisible();
  const selector = next.getByLabel("Motor de exportación");
  if (process.env.BLOODSHOT_ENABLED === "true") {
    await selector.selectOption("bloodshot");
    await expect(next.getByText(/bloodshot 0\.1\.1.*backend/)).toBeVisible({
      timeout: 90000,
    });
    await next.reload();
    await expect(next.getByText(/bloodshot 0\.1\.1.*backend/)).toBeVisible();
    await expect(next.getByText(/165 frames/)).toBeVisible();
  } else {
    await expect(selector.locator('option[value="bloodshot"]')).toBeDisabled();
  }
});

test("diez vídeos, eventos, tres actos, corrección y descarga del MP4 nuevo", async ({
  page,
}, testInfo) => {
  test.setTimeout(240000);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Escapada");
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: "Viaje" });
  await page.getByLabel("Duración en segundos").fill("10");
  await page
    .getByRole("combobox", { name: "Modo", exact: true })
    .selectOption("fixture");
  await page.getByText("Crear montaje").click();
  // The library may already contain another project's play button.
  await expect(
    page.getByRole("heading", { name: "Escapada", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({
    timeout: 150000,
  });
  const projectUrl = new URL(page.url());
  const projectId = projectUrl.pathname.split("/")[2];
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const { createHash } = await import("node:crypto");
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const manifest = () =>
    JSON.parse(
      readFileSync(join(WORKSPACE_ROOT, projectId, "manifest.json"), "utf8"),
    );
  const first = manifest();
  expect(first.output).toMatchObject({ revision: 1, frames: 300 });
  expect(first.qa.final.passed).toBe(true);
  expect(Object.values(first.evidence)).toContainEqual(
    expect.objectContaining({ transfer: "arib-std-b67" }),
  );
  await expect(page.getByText(/10 clips ·/)).toBeVisible();
  await expect(page.getByText(/HDR sin conversión SDR/)).toBeVisible();
  await page.getByText("Clips", { exact: true }).click();
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await page.getByRole("button", { name: /Risa · 0.90/ }).click();
  const proxy = page.locator("dialog video");
  await expect(proxy).toHaveAttribute("src", /^blob:/);
  const endpoint = async (frame: number) => {
    await expect(page.getByText(/Fin del momento/)).toBeVisible({
      timeout: 10000,
    });
    const state = await proxy.evaluate((node) => {
      const el = node as HTMLVideoElement;
      return { paused: el.paused, seconds: el.currentTime };
    });
    expect(state.paused).toBe(true);
    expect(state.seconds).toBeCloseTo(frame / 30, 1);
  };
  await endpoint(42 - 27);
  await page.getByRole("button", { name: "Seguir con el clip" }).click();
  await expect
    .poll(() => proxy.evaluate((v) => (v as HTMLVideoElement).currentTime))
    .toBeGreaterThan(1.6);
  await page.getByLabel("Cerrar").click();
  const finder = page.getByRole("search", {
    name: "Buscar momentos en los clips",
  });
  const search = finder.getByRole("searchbox");
  await search.fill("MIRA simulacion");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await search.press("Enter");
  await endpoint(21 - 6);
  await page.keyboard.press("Escape");
  await finder.getByRole("button", { name: "Restablecer" }).click();
  await expect(search).toBeFocused();
  await expect(page.locator("tbody tr")).toHaveCount(10);
  await page.getByText("Montaje", { exact: true }).click();
  await expect(page.locator(".act")).toHaveCount(3);
  await expect(page.locator(".cut")).toHaveCount(10);
  await page.getByText("Editar corte").first().click();
  await page.getByText("Acortar", { exact: true }).click();
  await expect(page.getByText(/Versión 2/)).toBeVisible();
  await page.getByText("Vista previa", { exact: true }).click();
  await expect(page.getByText(/285 frames/)).toBeVisible({ timeout: 90000 });
  await page.reload();
  await expect(page.getByText(/285 frames/)).toBeVisible();
  const video = page.locator("video");
  await expect
    .poll(() => video.evaluate((v) => (v as HTMLVideoElement).duration))
    .toBeCloseTo(9.5, 1);
  await video.evaluate((v) => {
    const el = v as HTMLVideoElement;
    el.pause();
    el.currentTime = 5;
  });
  await expect
    .poll(() => video.evaluate((v) => (v as HTMLVideoElement).currentTime))
    .toBeCloseTo(5, 1);
  const downloading = page.waitForEvent("download");
  await page.getByText("Descargar MP4").click();
  const download = await downloading;
  expect(download.suggestedFilename()).toBe("Escapada.mp4");
  const path = testInfo.outputPath("revision2.mp4");
  await download.saveAs(path);
  const second = manifest();
  expect(second.catalog).toEqual(first.catalog);
  expect(second.usage).toEqual(first.usage);
  expect(second.timings).not.toHaveProperty("Indexando clips");
  expect(second.output).toMatchObject({ revision: 2, frames: 285 });
  expect(second.qa.final.passed).toBe(true);
  expect(second.qa.final.sha256).not.toBe(first.qa.final.sha256);
  expect(createHash("sha256").update(readFileSync(path)).digest("hex")).toBe(
    second.qa.final.sha256,
  );
  const { execFileSync } = await import("node:child_process");
  const stream = JSON.parse(
    execFileSync(
      "ffprobe",
      ["-v", "error", "-show_streams", "-of", "json", path],
      { encoding: "utf8" },
    ),
  ).streams;
  expect(stream[0]).toMatchObject({
    width: 1920,
    height: 1080,
    codec_name: "h264",
    nb_frames: "285",
  });
  expect(stream[1]).toMatchObject({
    sample_rate: "48000",
    channels: 2,
    codec_name: "aac",
  });
  await page.getByText("Historial de edición").click();
  await page.getByRole("button", { name: "Proponer versión 1" }).click();
  await expect(
    page.getByRole("heading", { name: "Propuesta pendiente" }),
  ).toBeVisible();
  await page.getByText(/Comparar cortes y sonido/).click();
  const compare = page.getByRole("region", { name: "Comparación de montaje" });
  await expect(compare.getByLabel("Posición del montaje")).toHaveAttribute(
    "max",
    "299",
  );
  await compare.getByRole("button", { name: "Versión guardada" }).click();
  await expect(compare.getByLabel("Posición del montaje")).toHaveAttribute(
    "max",
    "284",
  );
  const acceptReview = page.getByRole("button", { name: "Aceptar y exportar" });
  await expect(acceptReview).toBeDisabled();
  await expect(
    page.getByText("Vuelve a Propuesta para aprobar los cambios."),
  ).toBeVisible();
  await compare.getByRole("button", { name: "Propuesta", exact: true }).click();
  await expect(compare.getByLabel("Posición del montaje")).toHaveAttribute(
    "max",
    "299",
  );
  await expect(acceptReview).toBeEnabled();
  await page.getByRole("button", { name: "Descartar", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Propuesta pendiente" }),
  ).toHaveCount(0);
  expect(manifest().output).toEqual(second.output);
  expect(manifest().usage).toEqual(first.usage);
});

test("la publicación de una copia local sigue visible si se pierde la respuesta", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  // Pause the actual response after the server has finished publishing the album.
  const session = await page.context().newCDPSession(page);
  await session.send("Fetch.enable", {
    patterns: [{ urlPattern: "*/api/import", requestStage: "Response" }],
  });
  const paused = new Promise<{
    requestId: string;
    responseStatusCode?: number;
  }>((resolve) => session.once("Fetch.requestPaused", resolve));
  const requests: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/import") requests.push(r.url());
  });
  const folder = page.getByLabel("Carpeta de vídeos");
  const before = await folder
    .locator("option")
    .evaluateAll((options) =>
      options.map((o) => (o as HTMLOptionElement).value),
    );
  const picker = page.getByLabel("Seleccionar archivos");
  const file = {
    name: "detalle.jpg",
    mimeType: "image/jpeg",
    buffer: Buffer.from("fixture"),
  };
  await picker.setInputFiles(file);
  const response = await paused;
  expect(response.responseStatusCode).toBe(200);
  await expect(page.getByText("Finalizando la importación…")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Cancelar copia" }),
  ).toHaveCount(0);
  await expect(
    page.getByRole("button", { name: "Crear montaje" }),
  ).toBeDisabled();
  // Read the server receipt in the harness. Neither the page nor its
  // retry logic receives it. A second import can finish in another tab
  // while the first page waits for confirmation.
  const { body, base64Encoded } = await session.send("Fetch.getResponseBody", {
    requestId: response.requestId,
  });
  const { folderId } = JSON.parse(
    base64Encoded ? Buffer.from(body, "base64").toString("utf8") : body,
  );
  expect(folderId).toMatch(/^[a-f0-9]{64}$/);
  expect(before).not.toContain(folderId);
  const other = await page.request.post("/api/import", {
    headers: { "x-heirloom-import": "1" },
    multipart: { media: { ...file, name: "otro.jpg" } },
  });
  expect(other.status()).toBe(200);
  const otherId = (await other.json()).folderId;
  expect(otherId).not.toBe(folderId);
  await session.send("Fetch.failRequest", {
    requestId: response.requestId,
    errorReason: "ConnectionReset",
  });
  await expect(page.getByRole("alert")).toContainText(
    "No se recibió la confirmación",
  );
  for (const id of [folderId, otherId])
    await expect(folder.locator('option[value="' + id + '"]')).toHaveCount(1);
  await picker.setInputFiles(file);
  await expect(
    page.getByRole("button", { name: /Arrastra archivos/ }),
  ).toBeDisabled();
  expect(requests).toHaveLength(1);
  await page.getByRole("button", { name: "Ya revisé la biblioteca" }).click();
  await expect(
    page.getByRole("button", { name: /Arrastra archivos/ }),
  ).toBeEnabled();
});

test("importación local, formato vertical, propuesta por escena y comparación", async ({
  page,
}) => {
  test.setTimeout(200000);
  const { join } = await import("node:path");
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Recuerdos · Vertical");
  const wait = page.waitForResponse((r) => r.url().endsWith("/api/import"), {
    timeout: 20000,
  });
  await page
    .getByLabel("Seleccionar archivos")
    .setInputFiles([
      join(IMPORT_ROOT, "Prueba", "A.mp4"),
      join(IMPORT_ROOT, "Prueba", "B.mp4"),
      "public/demo/1476514525535-07fb3b4ae5f1.jpg",
      join(IMPORT_ROOT, "Test.wav"),
    ]);
  const response = await wait;
  expect(response.status(), await response.text()).toBe(200);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await expect(page.getByLabel(/Incluir fotos/)).toBeChecked();
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("10");
  const custom = await page.getByLabel("Pista musical").inputValue();
  await page.getByRole("button", { name: "Festivo", exact: true }).click();
  await expect(page.getByLabel("Pista musical")).toHaveValue(custom);
  await page.getByLabel("Formato de salida").selectOption("portrait");
  await page.getByLabel("Estilo de montaje").selectOption("lively");
  await page.getByLabel("Duración en segundos").fill("6");
  if (process.env.QA_CAPTURES)
    await page.screenshot({ path: process.env.QA_CAPTURES + "/import.png" });
  await page.getByText("Crear montaje").click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 110000 });
  await page.getByText("Montaje", { exact: true }).click();
  await expect(page.locator(".filmstrip a")).toHaveCount(3);
  const strip = page.locator(".filmstrip a");
  const before = await strip.first().getAttribute("title");
  await strip.first().dragTo(strip.last());
  await expect(strip.last()).toHaveAttribute(
    "title",
    new RegExp(before!.split(" · ").at(-1)!),
  );
  await page.getByRole("button", { name: "Deshacer" }).click();
  await expect(strip.first()).toHaveAttribute("title", before!);
  await page.getByRole("button", { name: "Rehacer" }).click();
  await page.getByRole("button", { name: "Volver al original" }).click();
  await page.getByLabel("Dirigir la película").fill("Termina con un abrazo");
  await page.getByLabel("Buscar en el catálogo").click();
  await page.locator(".recipes>button").first().click();
  await expect(page.getByText(/Sin confirmar.*abrazo/)).toBeVisible();
  await page.getByRole("button", { name: "Reproducir montaje" }).click();
  await expect
    .poll(() =>
      page
        .locator(".monitor video")
        .evaluate((v) => (v as HTMLVideoElement).currentTime),
    )
    .toBeGreaterThan(0.1);
  await expect(strip.nth(1)).toHaveAttribute("aria-current", "true", {
    timeout: 12000,
  });
  await page.getByRole("button", { name: "Pausar montaje" }).click();
  await page.getByRole("button", { name: "Volver al original" }).click();
  if (process.env.QA_CAPTURES)
    await page.screenshot({
      path: process.env.QA_CAPTURES + "/montaje.png",
      fullPage: true,
    });
  await page.getByText("Editar corte").first().click();
  await page
    .getByLabel("Probar otra escena")
    .fill("Otra toma con más movimiento");
  await page.getByText("Proponer cambio").click();
  await expect(
    page.getByRole("heading", { name: "Propuesta pendiente" }),
  ).toBeVisible();
  await page.getByLabel("Fotograma siguiente", { exact: true }).click();
  const playhead = await page.getByLabel("Posición del montaje").inputValue();
  await page.getByText("Color, fundidos y títulos").click();
  await page.getByLabel("Título", { exact: true }).fill("Un domingo");
  await expect(page.getByLabel("Posición del montaje")).toHaveValue(playhead);
  await expect(page.getByText("Aceptar y exportar")).toBeDisabled();
  await page.reload();
  await expect(page.getByText("Recuperar borrador")).toBeVisible();
  await expect(page.getByText("Aceptar y exportar")).toBeDisabled();
  await page.getByText("Descartar borrador").click();
  await page.getByText("Aceptar y exportar").click();
  await expect(page.getByText("Versión 2", { exact: true })).toBeVisible();
  await page.getByText("Vista previa", { exact: true }).click();
  const history = page.getByLabel("Comparar con otra exportación");
  await expect(history).toBeVisible({ timeout: 80000 });
  await history.selectOption({ index: 1 });
  await expect(page.locator("video")).toHaveCount(2);
  await expect
    .poll(() =>
      page
        .locator("video")
        .first()
        .evaluate((v) => (v as HTMLVideoElement).videoHeight),
    )
    .toBe(1920);
  if (process.env.QA_CAPTURES)
    await page.screenshot({
      path: process.env.QA_CAPTURES + "/comparar.png",
      fullPage: true,
    });
});

test("Google Fotos usa una pestaña separada y devuelve el control si se deniega o cancela", async ({
  page,
  context,
}) => {
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  const connect = page.getByRole("button", {
    name: "Importar desde Google Fotos",
  });
  const link = page.getByRole("link", { name: "Abrir Google Fotos" });
  const submit = page.getByRole("button", { name: "Crear montaje" });
  // A previously imported mixed album may sort first. Start with a specific
  // valid selection so denial cannot either approve it or silently replace it.
  const folder = page.getByLabel("Carpeta de vídeos");
  await folder.selectOption({ label: "Prueba" });
  const chosen = await folder.inputValue();
  await expect(submit).toBeEnabled();
  await connect.click();
  await expect(link).toHaveAttribute("target", "_blank");
  await expect(submit).toBeDisabled();
  const auth = new URL((await link.getAttribute("href"))!);
  expect(auth.origin).toBe("https://accounts.google.com");
  expect(auth.searchParams.get("redirect_uri")).toBe(
    new URL("/api/google-photos", page.url()).href,
  );
  const callback = await context.newPage();
  // Simulate declining the prompt. No real account, code or external call.
  await callback.goto(
    "/api/google-photos?error=access_denied&state=" +
      auth.searchParams.get("state"),
  );
  await expect(callback.getByText(/Vuelve a Heirloom/)).toBeVisible();
  await callback.close();
  await expect(
    page.getByRole("alert").filter({ hasText: "No se autorizó" }),
  ).toBeVisible({ timeout: 10000 });
  await expect(submit).toBeEnabled();
  await expect(folder).toHaveValue(chosen);
  await connect.click();
  await expect(link).toBeVisible();
  await page
    .getByRole("button", { name: "Cancelar", exact: true })
    .first()
    .click();
  await expect(connect).toBeEnabled({ timeout: 10000 });
  await expect(submit).toBeEnabled();
  await expect(folder).toHaveValue(chosen);
});

test("solo fotos · escuchar Walzer y exportar con título y encadenados", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("La cosecha");
  let release!: () => void;
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/import", async (route) => {
    await hold;
    await route.continue();
  });
  await page
    .getByLabel("Seleccionar archivos")
    .setInputFiles([
      "public/demo/1470071459604-3b5ec3a7fe05.jpg",
      "public/demo/1476514525535-07fb3b4ae5f1.jpg",
      "public/demo/1518837695005-2083093ee35b.jpg",
    ]);
  await expect(
    page.getByText(/Copiando|Finalizando la importación/),
  ).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("7");
  release();
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("7");
  await page.getByRole("button", { name: /Usar duración sugerida/ }).click();
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("9");
  await page.getByLabel("Pista musical").selectOption("walzer-play");
  await page.getByRole("button", { name: "Íntimo", exact: true }).click();
  await expect(page.getByLabel("Estilo de montaje")).toHaveValue("intimate");
  await expect(page.getByLabel("Transición entre actos")).toHaveValue("cross");
  await expect(page.getByLabel("Pista musical")).toHaveValue("walzer-tender");
  await page
    .getByRole("combobox", { name: "Pista musical" })
    .selectOption("walzer-tender");
  await expect(
    page.getByLabel("Incluir fotos", { exact: false }),
  ).toBeChecked();
  const sample = page.locator(".audition audio");
  await expect
    .poll(() => sample.evaluate((node) => (node as HTMLAudioElement).duration))
    .toBeCloseTo(12, 0);
  expect(
    await sample.evaluate((node) => (node as HTMLAudioElement).paused),
  ).toBe(true);
  await sample.evaluate(async (node) => {
    const v = node as HTMLAudioElement;
    v.muted = true;
    await v.play();
    v.pause();
  });
  await page.getByLabel("Estilo de montaje").selectOption("classic");
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Transición entre actos").selectOption("cross");
  await page.getByLabel(/Abrir con un título/).check();
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 85000 });
  await page.getByText("Vista previa", { exact: true }).click();
  await expect(page.getByText("Ver en TV", { exact: true })).toBeVisible();
  await expect(page.getByText(/180 frames/)).toBeVisible();
  await page.getByText("Montaje", { exact: true }).click();
  await page.getByText("Color, fundidos y títulos").click();
  await expect(page.getByLabel("Transición entre actos")).toHaveValue("cross");
  await expect(page.getByLabel("Título", { exact: true })).toHaveValue(
    "La cosecha",
  );
  const below = page.getByLabel("Título abajo, con fondo oscuro");
  const opening = page.locator(".monitor .openingTitle");
  await expect(below).toBeChecked();
  await expect(opening).toHaveText("La cosecha");
  await below.uncheck();
  await expect(opening).toHaveCount(0);
  await page.getByLabel("Deshacer", { exact: true }).click();
  await expect(opening).toHaveText("La cosecha");
  await page.getByLabel("Rehacer", { exact: true }).click();
  await expect(below).not.toBeChecked();
  await page.reload();
  await page.getByText("Recuperar borrador", { exact: true }).click();
  await page.getByText("Color, fundidos y títulos").click();
  await expect(below).not.toBeChecked();
  await below.check();
  await expect(opening).toHaveText("La cosecha");
});

test("ajuste a un fotograma, bucle, mezcla y recuperación en la misma pestaña", async ({
  page,
}) => {
  test.setTimeout(210000);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Las voces del álbum");
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: "Prueba" });
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+\/?$/);
  await expect(page.getByText("Reproducir", { exact: true })).toBeVisible({
    timeout: 90000,
  });
  await page.getByText("Montaje", { exact: true }).click();
  await page.getByLabel("Fotograma siguiente", { exact: true }).click();
  await expect(page.locator(".tc")).toHaveText("00:00:01");
  await page.getByLabel("Fotograma anterior", { exact: true }).click();
  await expect(page.locator(".tc")).toHaveText("00:00:00");
  const strip = page.locator(".filmstrip a");
  await strip.last().click();
  await page.getByLabel("Repetir toma").click();
  await expect(page.getByLabel("Repetir toma")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByText("Ajuste fino y sonido de la toma").click();
  await expect(
    page.getByLabel("Nivel del audio original y tramo elegido"),
  ).toBeVisible();
  await page.getByLabel("Desplazar fragmento +5 f", { exact: true }).click();
  await expect(page.locator(".sourceReadout")).toContainText("00:00:05");
  const score = page.getByLabel("Música en toma 3", { exact: true });
  await score.click();
  await expect(score).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator(".rush audio")).toHaveJSProperty("muted", true);
  await page.getByLabel("Mezcla de la película").selectOption("20");
  await expect(page.getByText(/Borrador en esta pestaña/)).toBeVisible();
  await page.reload();
  await page.getByText("Recuperar borrador", { exact: true }).click();
  await strip.last().click();
  await page.getByText("Ajuste fino y sonido de la toma").click();
  await expect(page.locator(".sourceReadout")).toContainText("00:00:05");
  await expect(page.getByLabel("Mezcla de la película")).toHaveValue("20");
  await expect(score).toHaveAttribute("aria-pressed", "false");
  const publication = page.getByRole("status", { name: "Película exportada" });
  await expect(publication).toContainText("Sin el borrador");
  const previous = publication.getByRole("link", { name: "Ver versión 1" });
  await expect(previous).toBeVisible();
  await page.getByRole("button", { name: "Guardar y exportar" }).click();
  await expect(page.getByText("Versión 2", { exact: true })).toBeVisible();
  await expect(publication).toContainText("Lista para ver", { timeout: 70000 });
  await expect(previous).toHaveCount(0);
  await publication.getByRole("link", { name: "Ver versión 2" }).click();
  await expect(
    page.getByRole("heading", { name: "Versión 2", exact: true }),
  ).toBeVisible();
  await expect(page.getByText(/180 frames/)).toBeVisible({ timeout: 70000 });
  await expect(page.getByText("Ver en TV", { exact: true })).toBeVisible();
});

test("Conexiones · prueba de Gemini y montaje de una foto y un vídeo de Picker con transporte sintético", async ({
  page,
  context,
}) => {
  test.setTimeout(180000);
  await page.goto("/");
  await page.getByRole("button", { name: "Conexiones" }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByText("En el entorno")).toHaveCount(2);
  await dialog.getByText("Modelos y privacidad").click();
  await expect(dialog.getByText(/Montaje · gemini-3\.8-flash/)).toBeVisible();
  await expect(
    dialog.getByText(/Imagen · gemini-3\.5-flash-lite/),
  ).toBeVisible();
  await expect(dialog.getByText(/reemplazos de Google/)).toBeVisible();
  await expect(dialog).not.toContainText(
    /test-google-local|test-only|test-local/,
  );
  await dialog.getByRole("button", { name: "Probar Gemini" }).click();
  await expect(dialog.getByRole("status")).toContainText("tres pruebas", {
    timeout: 20000,
  });
  await expect(dialog.getByText("Probado", { exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByText("Nuevo proyecto").click();
  await page
    .getByRole("button", { name: "Importar desde Google Fotos" })
    .click();
  const link = page.getByRole("link", { name: "Abrir Google Fotos" });
  await expect(link).toBeVisible();
  const auth = new URL((await link.getAttribute("href"))!);
  const cb = new URL(auth.searchParams.get("redirect_uri")!);
  cb.searchParams.set("state", auth.searchParams.get("state")!);
  cb.searchParams.set("code", "test-picker");
  await context.route("https://photos.google.com/**", (route) =>
    route.fulfill({ body: "Selección simulada", contentType: "text/plain" }),
  );
  const picker = await context.newPage();
  await picker.goto(cb.href);
  await expect(picker).toHaveURL(
    "https://photos.google.com/picker/fixture/autoclose",
  );
  await picker.close();
  await expect(dialog.getByText("Google Fotos · 2 archivos")).toBeVisible();
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("4.5");
  await expect(page.getByLabel(/Incluir fotos/)).toBeChecked();
  await page.getByLabel("Nombre del proyecto").fill("Colores de prueba");
  await page
    .getByRole("combobox", { name: "Modo", exact: true })
    .selectOption("automatic");
  const share = page.getByLabel(/Autorizo enviar muestras/);
  const limited = page.getByLabel(/Confirmo que mi proyecto de Gemini/);
  await expect(share).not.toBeChecked();
  await share.check();
  await expect(limited).not.toBeChecked();
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(dialog).toBeVisible();
  await limited.check();
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 90000 });
  await page.getByText("Vista previa", { exact: true }).click();
  await expect(page.getByText(/135 frames/)).toBeVisible();
  await page.getByText("Detalles del procesamiento").click();
  await expect(page.getByText(/IA · 40 tokens/)).toBeVisible();
});

test("recupera el primer montaje desde Clips sin volver a enviar el catálogo a Gemini", async ({
  page,
}) => {
  test.setTimeout(180000);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Tarde de prueba");
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: "Prueba" });
  await page.getByLabel("Duración en segundos").fill("6");
  await page
    .getByRole("combobox", { name: "Modo", exact: true })
    .selectOption("automatic");
  await page.getByLabel(/Autorizo enviar muestras/).check();
  await page.getByText("Crear montaje").click();
  await expect(page.getByRole("alert")).toContainText(/Montaje.*otro corte/);
  await page.getByText(/Consumo de IA/).click();
  await expect(page.getByText(/IA · 40 tokens/)).toBeVisible();
  await page.getByText("Clips", { exact: true }).click();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Reintentar con Gemini" }),
  ).toBeVisible();
  const { readFileSync } = await import("node:fs");
  const { join } = await import("node:path");
  const projectId = new URL(page.url()).pathname.split("/")[2];
  const manifest = join(
    JSON.parse(process.env.HS_TEST_ENV!).WORKSPACE_ROOT,
    projectId,
    "manifest.json",
  );
  const before = JSON.parse(readFileSync(manifest, "utf8"));
  expect(before.edl).toBeUndefined();
  expect(before.usage.map((x: { model: string }) => x.model)).toEqual([
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
  ]);
  await page.getByRole("button", { name: "Montar en local" }).click();
  const movie = page.getByRole("link", { name: "Ver película" });
  await expect(movie).toBeVisible({ timeout: 90000 });
  await expect(page.getByText(/Análisis Gemini · Montaje local/)).toBeVisible();
  const after = JSON.parse(readFileSync(manifest, "utf8"));
  expect(after.catalog).toEqual(before.catalog);
  expect(after.usage).toEqual(before.usage);
  expect(after.edl.acts).toHaveLength(3);
  expect(after.qa.final).toMatchObject({ passed: true, frames: 180 });
  await movie.click();
  await expect(page.getByText(/180 frames/)).toBeVisible();
});

test("la autorización mantiene el álbum al actualizar y otra pista recalcula la sugerencia", async ({
  page,
}) => {
  const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const { join, basename } = await import("node:path");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  const folder = page.getByLabel("Carpeta de vídeos");
  const original = await folder.inputValue();
  await page
    .getByRole("combobox", { name: "Modo", exact: true })
    .selectOption("automatic");
  const share = page.getByLabel(/Autorizo enviar muestras/);
  await share.check();
  const inserted = mkdtempSync(join(IMPORT_ROOT, "!Álbum-"));
  try {
    await page.evaluate(() =>
      window.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(
      folder.locator("option", { hasText: basename(inserted) }),
    ).toHaveCount(1);
    await expect(folder).toHaveValue(original);
    await expect(share).toBeChecked();
    await folder.selectOption({ label: basename(inserted) });
    await expect(share).not.toBeChecked();
  } finally {
    rmSync(inserted, { recursive: true, force: true });
  }
  await page
    .getByRole("combobox", { name: "Modo", exact: true })
    .selectOption("manual");
  const uploads = page.getByLabel("Seleccionar archivos");
  await uploads.setInputFiles([
    "public/demo/1470071459604-3b5ec3a7fe05.jpg",
    "public/demo/1476514525535-07fb3b4ae5f1.jpg",
  ]);
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("6");
  const track = join(WORKSPACE_ROOT, "corta.wav");
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:d=2",
    track,
  ]);
  await uploads.setInputFiles(track);
  await expect(page.getByText(/Usar duración sugerida · 2 s/)).toBeVisible();
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("2");
  await page.getByText("Ritmo · Detectar automáticamente").click();
  await page.getByLabel("BPM opcional").fill("94");
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await expect(page.getByLabel("BPM opcional")).toHaveValue("");
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("6");
});

test("el director prepara en local y con Gemini, y el estudio recibe la propuesta CLI sin recargar", async ({
  page,
}) => {
  test.setTimeout(260000);
  type Tools = {
    snapshot: {
      execute: () => Promise<
        Array<{
          component: string;
          ref: string;
          value: string;
          actions: string[];
        }>
      >;
    };
    act: { execute: (o: unknown) => Promise<{ ok: boolean }> };
  };
  type AgentWindow = Window & { studioTools: Tools };
  // Exercise the real UI-SDK bridge even on a browser without native WebMCP.
  await page.addInitScript(() => {
    const tools: Record<string, unknown> = {};
    Object.defineProperty(window, "studioTools", { value: tools });
    Object.defineProperty(document, "modelContext", {
      value: {
        async registerTool(
          tool: { name: string },
          { signal }: { signal: AbortSignal },
        ) {
          tools[tool.name] = tool;
          signal.addEventListener("abort", () => {
            delete tools[tool.name];
          });
        },
      },
      configurable: true,
    });
  });
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Estación de prueba");
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: "Prueba" });
  // A previous upload may sort ahead of the fixture and last only 2 s.
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel("Duración en segundos").fill("6");
  const create = page.getByRole("button", { name: "Crear montaje" });
  await expect(create).toBeEnabled({ timeout: 15000 });
  await create.click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 110000 });
  const projectId = new URL(page.url()).pathname.split("/")[2];
  const { join } = await import("node:path");
  const { readFileSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const state = () =>
    JSON.parse(
      readFileSync(
        join(env.WORKSPACE_ROOT, projectId, "manifest.json"),
        "utf8",
      ),
    );
  const before = state();
  const snapshot = () =>
    page.evaluate(() =>
      (window as unknown as AgentWindow).studioTools.snapshot.execute(),
    );
  await page.waitForFunction(
    () => !!(window as unknown as AgentWindow).studioTools?.snapshot,
  );
  const targets = await snapshot();
  expect(targets.map((t) => t.component)).toEqual(["heirloom-director"]);
  const [{ ref, actions }] = targets;
  expect(actions).toEqual(["open", "selectShot", "prepareLocal"]);
  expect(JSON.stringify(targets)).not.toContain(projectId);
  const act = async (action: string, ...args: unknown[]) =>
    page.evaluate(
      (step) =>
        (window as unknown as AgentWindow).studioTools.act.execute({
          steps: [step],
        }),
      { ref, action, args },
    );
  expect((await act("open")).ok).toBe(true);
  const d = page.getByRole("dialog", { name: "Estación de prueba" });
  const selector = d.getByRole("combobox", { name: "Director", exact: true });
  const message = d.getByLabel("Mensaje para el director");
  const send = d.getByLabel("Enviar al director");
  await expect(d).toBeVisible();
  expect((await act("selectShot", 2)).ok).toBe(true);
  await expect(
    d.getByRole("combobox", { name: "Toma seleccionada" }),
  ).toHaveValue("2");
  expect((await act("prepareLocal", "Título: Primavera")).ok).toBe(true);
  await expect(
    d.getByText("Título · Primavera", { exact: true }),
  ).toBeVisible();
  expect(JSON.stringify(await snapshot())).not.toMatch(
    /Estación|Primavera|Prueba|\.mp4/,
  );
  expect((await act("accept")).ok).toBe(false);
  expect((await act("press", "Pasar a revisión")).ok).toBe(false);
  await message.fill("Crédito: Nosotros");
  expect((await act("prepareLocal", "Título: Otro")).ok).toBe(false);
  await message.press("Enter");
  await expect(d.getByText("Crédito · Nosotros")).toBeVisible();
  await d.getByRole("button", { name: "Deshacer cambio" }).click();
  await expect(d.getByText("Crédito · Nosotros")).toHaveCount(0);
  await expect(
    d.getByText("Título · Primavera", { exact: true }),
  ).toBeVisible();
  await selector.selectOption("gemini");
  const useKey = d.getByLabel(/Usar la clave de análisis/);
  await useKey.check();
  await message.fill("Dale calidez a la película");
  await expect(send).toBeDisabled();
  await d.getByLabel(/Autorizo el envío/).check();
  await send.click();
  await expect(d.getByText("Gemini · 20 tokens")).toBeVisible();
  await expect(d.getByText("Color cálido", { exact: true })).toBeVisible();
  expect((await act("prepareLocal", "Título: Otro")).ok).toBe(false);
  await selector.selectOption("openai");
  await expect(
    d.getByText(/Configura la clave en Mis proyectos/),
  ).toBeVisible();
  await selector.selectOption("gemini");
  await expect(useKey).not.toBeChecked();
  await useKey.check();
  await expect(d.getByLabel(/Autorizo el envío/)).not.toBeChecked();
  await selector.selectOption("local");
  await d.getByText(/Comparar cortes y sonido/).click();
  const compare = d.getByRole("region", { name: "Comparación de montaje" });
  await expect(compare.locator(".monitor")).toHaveAttribute("data-tone", "sun");
  await expect(compare.locator(".monitor strong")).toHaveText("Primavera");
  const activeShot = d.getByRole("combobox", { name: "Toma seleccionada" });
  await expect(activeShot).toHaveValue("1");
  await activeShot.selectOption("2");
  await expect(compare.getByText(/Toma 2 de 3/)).toBeVisible();
  const boundary = Number(
    await compare.getByLabel("Posición del montaje").inputValue(),
  );
  expect(boundary).toBeGreaterThan(1);
  await compare.getByLabel("Fotograma anterior").click();
  await expect(activeShot).toHaveValue("1");
  const range = compare.getByLabel("Posición del montaje");
  const frame = await range.inputValue();
  expect(Number(frame)).toBe(boundary - 1);
  await compare.getByLabel("Silenciar prueba").click();
  await compare.getByRole("button", { name: "Versión guardada" }).click();
  await expect(range).toHaveValue(frame);
  await expect(compare.getByLabel("Activar sonido")).toBeVisible();
  await expect(
    d.getByRole("button", { name: "Pasar a revisión" }),
  ).toBeDisabled();
  await expect(message).toBeEnabled();
  await expect(compare.locator(".monitor")).toHaveAttribute(
    "data-tone",
    "natural",
  );
  await compare.getByRole("button", { name: "Propuesta", exact: true }).click();
  await expect(range).toHaveValue(frame);
  await page.setViewportSize({ width: 375, height: 735 });
  await expect(compare.getByLabel("Prueba de montaje")).toBeInViewport({
    ratio: 0.9,
  });
  expect(await d.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(
    d.getByRole("button", { name: "Pasar a revisión" }),
  ).toBeInViewport({ ratio: 0.99 });
  await d.getByText(/Cerrar comparación/).click();
  await expect(message).toBeInViewport();
  await page.setViewportSize({ width: 1250, height: 820 });
  expect(state()).toEqual(before);
  await d.getByRole("button", { name: "Pasar a revisión" }).click();
  const pending = page.getByRole("heading", { name: "Propuesta pendiente" });
  await expect(pending).toBeVisible();
  const draft = state();
  expect(draft.proposalFinish).toMatchObject({
    title: "Primavera",
    color: "sun",
    credit: "",
  });
  expect(draft.edl).toEqual(before.edl);
  expect(draft.run).toEqual(before.run);
  expect(draft.output).toEqual(before.output);
  expect(JSON.stringify(draft)).not.toContain("Dale calidez");
  await page.getByRole("button", { name: "Descartar", exact: true }).click();
  await expect(pending).toHaveCount(0);
  const cli = (method: string, data: unknown) =>
    JSON.parse(
      execFileSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "scripts/agent.ts",
          method,
          "--propose-only",
          "--labels",
        ],
        {
          env: {
            ...process.env,
            ...env,
            DOTENV_CONFIG_PATH: join(env.WORKSPACE_ROOT, "empty.env"),
          },
          input: JSON.stringify(data),
          encoding: "utf8",
        },
      ),
    );
  const { command } = cli("director", {
    projectId,
    expectedRevision: 1,
    expectedCatalogHash: before.edl.catalogHash,
    message: "Título: Partido en casa; color cálido",
  });
  expect(command.action).toBe("propose");
  expect(cli("command", command)).toMatchObject({
    ok: true,
    receipt: { revision: 1 },
  });
  // The CLI changed only the proposal. Detect this without reload or focus.
  await expect(pending).toBeVisible({ timeout: 16000 });
  await page.getByRole("button", { name: "Aceptar y exportar" }).click();
  await expect(page.getByText("Versión 2", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 100000 });
  const after = state();
  expect(after.finish).toMatchObject({
    title: "Partido en casa",
    color: "sun",
  });
  expect(after.proposal).toBeUndefined();
  expect(after.output.receipt.final.passed).toBe(true);
  expect(after.output.revision).toBe(2);
  expect(after.output.id).not.toBe(before.output.id);
  expect(after.usage).toEqual(before.usage);
});
