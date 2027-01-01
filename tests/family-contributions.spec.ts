import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync, renameSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

test("una invitación sin conexión devuelve solo lo que el familiar y el organizador eligen, con crédito y corrección recuperables", async ({
  page,
  browser,
}, info) => {
  test.setTimeout(240000);
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const photo = info.outputPath("feria.jpg");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=160x100",
    "-frames:v",
    "1",
    "-threads",
    "1",
    photo,
  ]);
  const video = join(IMPORT_ROOT, "Prueba", "B.mp4"),
    declined = join(IMPORT_ROOT, "Prueba", "A.mp4");
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await page.getByText("Aportes familiares", { exact: true }).click();
  const inviteDownload = page.waitForEvent("download");
  await page
    .getByRole("link", { name: "Descargar invitación para la familia" })
    .click();
  const invitation = info.outputPath("invitacion.html");
  await (await inviteDownload).saveAs(invitation);
  const relative = await browser.newContext({
    offline: true,
    viewport: { width: 375, height: 812 },
  });
  const away = await relative.newPage();
  const external: string[] = [];
  away.on("request", (r) => {
    if (/^https?:/.test(r.url())) external.push(r.url());
  });
  await away.goto(pathToFileURL(invitation).href);
  await away
    .getByLabel("¿Qué nombre anotamos como crédito de tu aporte?")
    .fill("Tía Julia");
  await away
    .getByLabel("Elegir originales")
    .setInputFiles([photo, video, declined]);
  await away
    .getByLabel("¿Qué recuerdas? (opcional)")
    .first()
    .fill("La feria de mayo.");
  await away.getByRole("button", { name: "Guardar ficha" }).click();
  await expect(away.getByRole("status")).toContainText("confirma el permiso");
  await away.getByRole("checkbox").check();
  const returnDownload = away.waitForEvent("download");
  await away.getByRole("button", { name: "Guardar ficha" }).click();
  const manifest = info.outputPath("recuerdos.json");
  await (await returnDownload).saveAs(manifest);
  const entries = JSON.parse(readFileSync(manifest, "utf8")).entries;
  expect(entries).toHaveLength(3);
  expect(entries[0].sourceHash).toBe(
    createHash("sha256").update(readFileSync(photo)).digest("hex"),
  );
  expect(external).toEqual([]);
  expect(await away.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await relative.close();

  const picker = page.getByLabel("Fichas y originales familiares");
  const review = page.getByRole("region", {
    name: "Revisar aportes familiares",
  });
  const files = [manifest, photo, video, declined];
  const before = readdirSync(IMPORT_ROOT).filter((f) =>
    f.startsWith("Aportes familiares"),
  );
  await picker.setInputFiles(files);
  await expect(review.getByRole("checkbox", { checked: true })).toHaveCount(0);
  await review.getByLabel("A.mp4", { exact: true }).check();
  await page.getByRole("button", { name: "Cancelar revisión" }).click();
  expect(
    readdirSync(IMPORT_ROOT).filter((f) => f.startsWith("Aportes familiares")),
  ).toEqual(before);
  await picker.setInputFiles(files);
  await expect(review).toContainText("Tía Julia");
  await expect(review).toContainText("La feria de mayo.");
  await page.setViewportSize({ width: 375, height: 812 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  expect(await review.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await review.getByRole("button", { name: "Ver original · B.mp4" }).click();
  await expect(review.locator("video")).toHaveJSProperty("controls", true);
  await review.getByLabel("feria.jpg", { exact: true }).check();
  await review.getByRole("checkbox", { name: "B.mp4", exact: true }).check();
  await review
    .getByRole("button", { name: "Añadir seleccionados (2)" })
    .click();
  await expect(
    page.getByText("Carpeta elegida para este proyecto.", { exact: false }),
  ).toBeVisible();
  await page.setViewportSize({ width: 1200, height: 800 });
  const folder = await page
    .getByLabel("Carpeta de vídeos")
    .locator("option:checked")
    .textContent();
  expect(folder).toMatch(/^Aportes familiares /);
  const copied = readdirSync(join(IMPORT_ROOT, folder!));
  expect(copied).toHaveLength(3);
  expect(copied.join("")).not.toContain(entries[2].sourceHash);
  expect(
    readFileSync(join(IMPORT_ROOT, folder!, entries[1].sourceHash + ".mp4")),
  ).toEqual(readFileSync(video));
  await expect(
    page
      .getByRole("combobox", { name: "Modo", exact: true })
      .locator('option[value="automatic"]'),
  ).toBeDisabled();
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  const reopened = page.getByLabel("Carpeta de vídeos");
  await expect(reopened.locator("option:checked")).not.toHaveText(folder!);
  const mode = page.getByRole("combobox", { name: "Modo", exact: true });
  await expect(mode.locator('option[value="automatic"]')).toBeEnabled();
  await mode.selectOption("automatic");
  await page.getByLabel(/Autorizo enviar muestras/).check();
  await reopened.selectOption({ label: folder! });
  await expect(mode).toHaveValue("manual");
  await expect(mode.locator('option[value="automatic"]')).toBeDisabled();
  await expect(page.getByLabel(/Autorizo enviar muestras/)).toHaveCount(0);
  await page.getByText("Elegir originales de la carpeta familiar (2)").click();
  const savedPhoto = page.getByRole("checkbox", { name: /Foto 1 · Tía Julia/ });
  const savedVideo = page.getByRole("checkbox", {
    name: /Vídeo 2 · Tía Julia/,
  });
  await expect(savedPhoto).toBeChecked();
  await expect(savedVideo).toBeChecked();
  const pickerPanel = page
    .locator(".familyPanel")
    .filter({ hasText: "Elegir originales de la carpeta familiar" });
  const watch = page.getByRole("button", { name: "Ver original · Vídeo 2" });
  await page.getByRole("button", { name: "Ver original · Foto 1" }).click();
  await expect
    .poll(() =>
      pickerPanel
        .locator("img")
        .evaluate((img: HTMLImageElement) => img.naturalWidth),
    )
    .toBeGreaterThan(0);
  await watch.click();
  await expect(pickerPanel.locator("img")).toHaveCount(0);
  const film = pickerPanel.locator("video");
  await film.evaluate(async (v: HTMLVideoElement) => {
    v.muted = false;
    await v.play();
  });
  await expect
    .poll(() => film.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
  await expect(film).toHaveJSProperty("muted", false);
  await pickerPanel.locator("summary").click();
  await expect(film).toHaveCount(0);
  await pickerPanel.locator("summary").click();
  await expect(savedPhoto).toBeChecked();
  await expect(savedVideo).toBeChecked();
  await savedVideo.uncheck();
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("3");
  await savedVideo.check();
  await page.getByLabel("Nombre del proyecto").fill("Historias de la feria");
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel("Duración en segundos").fill("3");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(page.getByText("Editar montaje", { exact: true })).toBeVisible({
    timeout: 90000,
  });
  await page.getByRole("link", { name: "Clips", exact: true }).click();
  await page.getByText("Aportes familiares", { exact: true }).click();
  const credits = page.getByRole("region", {
    name: "Créditos y relatos familiares",
  });
  const source = credits
    .locator(".familyRow")
    .filter({ hasText: "La feria de mayo." });
  await source.getByRole("button", { name: /Corregir el aporte/ }).click();
  await source.getByLabel("Crédito del aporte").fill("Tía Julieta");
  await source
    .getByLabel("Aclaración familiar", { exact: true })
    .fill("Fue en junio.");
  const reuse = source.getByRole("checkbox", {
    name: "Usar también este crédito en proyectos nuevos de esta carpeta",
  });
  await expect(reuse).not.toBeChecked();
  await reuse.check();
  await source.getByRole("button", { name: "Guardar corrección" }).click();
  await expect(source).toContainText("Aclaración familiar · Fue en junio.");
  await expect(credits.locator("strong")).toHaveCount(2);
  const later = await page.context().newPage();
  try {
    await later.goto("/");
    await later.getByText("Nuevo proyecto", { exact: true }).click();
    await later
      .getByLabel("Carpeta de vídeos")
      .selectOption({ label: folder! });
    await later
      .getByText("Elegir originales de la carpeta familiar (2)")
      .click();
    await expect(
      later.getByRole("checkbox", {
        name: /Foto 1 · Tía Julieta · La feria de mayo/,
      }),
    ).toBeChecked();
    await later
      .getByRole("checkbox", { name: /Vídeo 2 · Tía Julia/ })
      .uncheck();
    await later
      .getByLabel("Nombre del proyecto")
      .fill("Otro proyecto de la feria");
    await later.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
    await later.getByRole("button", { name: "Crear montaje" }).click();
    await expect(
      later.getByText("Editar montaje", { exact: true }),
    ).toBeVisible({ timeout: 90000 });
    await later.getByRole("link", { name: "Clips", exact: true }).click();
    await later.getByText("Aportes familiares", { exact: true }).click();
    const carried = later.getByRole("region", {
      name: "Créditos y relatos familiares",
    });
    await expect(carried.locator("strong")).toContainText("Tía Julieta");
    await expect(carried).toContainText(
      "Crédito recibido originalmente · Tía Julia",
    );
    await expect(carried).toContainText("La feria de mayo.");
    await expect(carried).not.toContainText("Fue en junio.");
  } finally {
    await later.close();
  }
  await page.getByRole("link", { name: "Vista previa", exact: true }).click();
  await page.getByText("Guardar una copia privada").click();
  const backup = page.getByRole("region", { name: "Copia privada" });
  const consent = backup.getByLabel(/Incluir créditos y relatos/);
  await expect(consent).not.toBeChecked();
  await expect(backup).not.toContainText("Julia");
  const save = backup.getByRole("button", {
    name: "Crear copia en este equipo",
  });
  await save.click();
  await expect(backup.getByText("Copia verificada")).toBeVisible();
  const bundleIndex = async () => {
    const dir = (await backup.locator("code").innerText()).replace(
      /^~(?=\/)/,
      homedir(),
    );
    return readFileSync(join(dir, "project.json"), "utf8");
  };
  const ordinary = await bundleIndex();
  const editsOnly = (await backup.locator("code").innerText())
    .split("/")
    .at(-1)!;
  expect(JSON.parse(ordinary).familyLocal).toBe(true);
  expect(JSON.parse(ordinary).originals).toBeNull();
  expect(JSON.parse(ordinary).contributions).toBeUndefined();
  expect(ordinary).not.toMatch(/Tía Julia|La feria de mayo|Fue en junio/);
  await backup.getByLabel("Incluir los archivos importados").check();
  await consent.check();
  await backup
    .getByRole("button", { name: "Crear copia en este equipo" })
    .click();
  await expect(backup.getByText("Copia verificada")).toBeVisible();
  const familyCopy = JSON.parse(await bundleIndex());
  expect(familyCopy.contributions).toHaveLength(2);
  expect(
    familyCopy.revisions[0].catalog.clips.map(
      (c: { sourceHash: string }) => c.sourceHash,
    ),
  ).toEqual(
    entries.slice(0, 2).map((c: { sourceHash: string }) => c.sourceHash),
  );
  expect(familyCopy.contributions).toContainEqual({
    sourceHash: entries[0].sourceHash,
    credit: "Tía Julieta",
    submittedCredit: "Tía Julia",
    context: "La feria de mayo.",
    clarification: "Fue en junio.",
  });
  const saved = (await backup.locator("code").innerText()).split("/").at(-1)!;
  await page.goto("/");
  await page.getByText("Recuperar una copia", { exact: true }).click();
  await page.getByLabel("Copia guardada").selectOption({ label: editsOnly });
  const editsReview = page.getByRole("region", { name: "Recuperación local" });
  await editsReview
    .getByRole("button", { name: "Recuperar como proyecto nuevo" })
    .click();
  await editsReview
    .getByRole("link", { name: "Ver película recuperada" })
    .click();
  const restored = page.url().match(/projects\/([a-f0-9-]+)/)![1];
  const editsFolder = "Fuentes recuperadas " + restored;
  const editsReceipt = JSON.parse(
    readFileSync(
      join(IMPORT_ROOT, editsFolder, ".heirloom-family-local"),
      "utf8",
    ),
  );
  expect(editsReceipt).toEqual({ version: 1, files: [], entries: null });
  expect(readdirSync(join(IMPORT_ROOT, editsFolder))).toContain(
    ".heirloom-edits-only",
  );
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await expect(
    page
      .getByLabel("Carpeta de vídeos")
      .locator("option", { hasText: editsFolder }),
  ).toHaveCount(0);
  await page.getByRole("button", { name: "Cerrar", exact: true }).click();
  await page.getByText("Recuperar una copia", { exact: true }).click();
  await page.getByLabel("Copia guardada").selectOption({ label: saved });
  const recovery = page.getByRole("region", { name: "Recuperación local" });
  await expect(recovery).toContainText("créditos y relatos sin cifrar: 2");
  await recovery
    .getByRole("button", { name: "Recuperar como proyecto nuevo" })
    .click();
  await recovery.getByRole("link", { name: "Ver película recuperada" }).click();
  await page.getByRole("link", { name: "Clips", exact: true }).click();
  await page.getByText("Aportes familiares", { exact: true }).click();
  await expect(source.locator("strong")).toContainText("Tía Julieta");
  await expect(source).toContainText(
    "Crédito recibido originalmente · Tía Julia",
  );
  await expect(source).toContainText("Fue en junio.");
  await source.getByRole("button", { name: /Corregir el aporte/ }).click();
  await expect(reuse).toHaveCount(0);
  const recovered = page.url().match(/projects\/([a-f0-9-]+)/)![1];
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await page
    .getByLabel("Carpeta de vídeos")
    .selectOption({ label: "Fuentes recuperadas " + recovered });
  await page.getByText("Elegir originales de la carpeta familiar (2)").click();
  await expect(
    page.getByRole("checkbox", { name: /Foto 1 · Tía Julieta/ }),
  ).toBeChecked();
  await page.getByRole("checkbox", { name: /Vídeo 2 · Tía Julia/ }).uncheck();
  await expect(page.getByLabel("Duración en segundos")).toHaveValue("3");
  await page.getByLabel("Nombre del proyecto").fill("Solo la foto recuperada");
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(page.getByText("Editar montaje", { exact: true })).toBeVisible({
    timeout: 90000,
  });
  await page.getByRole("link", { name: "Clips", exact: true }).click();
  await page.getByText("Aportes familiares", { exact: true }).click();
  await expect(credits.locator("strong")).toHaveCount(1);
  await expect(credits.locator("strong")).toContainText("Tía Julieta");
  const marker = join(
    IMPORT_ROOT,
    "Fuentes recuperadas " + recovered,
    ".heirloom-family-local",
  );
  renameSync(marker, marker + ".apartado");
  try {
    await page.goto("/");
    await page.getByText("Nuevo proyecto", { exact: true }).click();
    await page
      .getByLabel("Carpeta de vídeos")
      .selectOption({ label: "Fuentes recuperadas " + recovered });
    await expect(
      page
        .getByRole("combobox", { name: "Modo", exact: true })
        .locator('option[value="automatic"]'),
    ).toBeDisabled();
    await page.getByText(/Elegir originales de la carpeta familiar/).click();
    await expect(page.getByRole("alert")).toContainText("selección aprobada");
    await expect(
      page.getByRole("button", { name: "Crear montaje" }),
    ).toBeDisabled();
  } finally {
    renameSync(marker + ".apartado", marker);
  }
});
