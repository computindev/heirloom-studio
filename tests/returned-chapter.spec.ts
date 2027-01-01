import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { familyFormat } from "../src/family-contribution";

const digest = (data: Buffer) =>
  createHash("sha256").update(data).digest("hex");

async function finishProject(page: Page, title: string) {
  await page.getByLabel("Nombre del proyecto").fill(title);
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel("Duración en segundos").fill("3");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(page).toHaveURL(/\/projects\/[a-f0-9-]+\/?$/);
  await expect(
    page.getByRole("heading", { name: title, exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Editar montaje", { exact: true })).toBeVisible({
    timeout: 90000,
  });
  await page.getByRole("link", { name: "Vista previa", exact: true }).click();
  await expect(
    page.getByRole("link", { name: /Descargar MP4 del proyecto/ }),
  ).toBeVisible();
  return page.url();
}

test("el dueño lleva una edición de un aporte a otra historia y elige el crédito al revisar", async ({
  page,
  request,
}, info) => {
  test.setTimeout(240000);
  page.context().setDefaultTimeout(20000);
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const original = join(IMPORT_ROOT, "Prueba", "B.mp4");
  const bytes = readFileSync(original);
  const sourceHash = digest(bytes);
  const privateCredit = "Nombre privado de la ficha";
  const privateAccount = "Un recuerdo reservado para el cuaderno.";
  const entry = {
    sourceHash,
    name: "B.mp4",
    size: bytes.length,
    credit: privateCredit,
    context: privateAccount,
  };
  const external: string[] = [];
  await page.context().route(/^https?:/, async (route) => {
    if (new URL(route.request().url()).hostname === "127.0.0.1")
      return route.continue();
    external.push(route.request().url());
    await route.abort();
  });
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await page
    .getByLabel("Seleccionar archivos")
    .setInputFiles(join(IMPORT_ROOT, "Prueba", "A.mp4"));
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  const destination = await finishProject(page, "El patio al amanecer");
  const handoff = page.getByRole("button", {
    name: "Añadir este aporte a otra historia",
  });
  await expect(handoff).toHaveCount(0);
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  const photo = info.outputPath("mediodia.jpg");
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "smptebars=s=240x160",
    "-frames:v",
    "1",
    "-threads",
    "1",
    photo,
  ]);
  await page.getByLabel("Seleccionar archivos").setInputFiles(photo);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await finishProject(page, "Al mediodía");
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await page.getByText("Aportes familiares", { exact: true }).click();
  await page.getByLabel("Fichas y originales familiares").setInputFiles([
    {
      name: "ficha.json",
      mimeType: "application/json",
      buffer: Buffer.from(
        JSON.stringify({ ...familyFormat, entries: [entry] }),
      ),
    },
    { name: "B.mp4", mimeType: "video/mp4", buffer: bytes },
  ]);
  const review = page.getByRole("region", {
    name: "Revisar aportes familiares",
  });
  await expect(review).toContainText(privateCredit);
  await review.getByRole("checkbox", { name: "B.mp4", exact: true }).check();
  await review
    .getByRole("button", { name: "Añadir seleccionados (1)" })
    .click();
  await expect(
    page.getByText(/Carpeta elegida para este proyecto/),
  ).toBeVisible();
  const familyFolder = await page
    .getByLabel("Carpeta de vídeos")
    .locator("option:checked")
    .innerText();
  const acceptedOriginal = join(IMPORT_ROOT, familyFolder, sourceHash + ".mp4");
  const source = await finishProject(page, "La tarde en el patio");
  const sourceId = new URL(source).pathname.split("/")[2];
  const film = page.getByRole("link", { name: /Descargar MP4 del proyecto/ });
  const sourceUrl = (await film.getAttribute("href"))!;
  const originalExport = await request.get(sourceUrl);
  expect(originalExport.ok()).toBe(true);
  const exported = digest(await originalExport.body());
  const edition = new URL(sourceUrl, source).pathname.split("/").at(-1);
  await expect(handoff).toBeVisible({ timeout: 4000 });
  await page.setViewportSize({ width: 375, height: 812 });
  const choose = async (beforeNavigation?: () => Promise<void>) => {
    await handoff.click();
    const target = page.getByLabel("Historia de destino");
    await expect(target).toHaveValue("");
    await expect(
      target.getByRole("option", { name: /La tarde en el patio/ }),
    ).toHaveCount(0);
    const open = page.getByRole("button", { name: "Revisar en esta historia" });
    await expect(open).toBeDisabled();
    await target.selectOption(new URL(destination).pathname.split("/")[2]);
    await expect(open).toBeEnabled();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBe(375);
    if (beforeNavigation) await beforeNavigation();
    await open.click();
    await expect(page).toHaveURL(destination);
    expect(
      await page.evaluate(() => JSON.stringify(history.state)),
    ).not.toContain(sourceId);
  };
  const chapters = page.getByRole("region", {
    name: "Capítulos de la historia",
  });
  const next = chapters.getByLabel("Película de otro proyecto");
  const credit = chapters.locator('[name="next-credit"]');
  const prepare = chapters.getByRole("button", {
    name: "Preparar vista previa",
  });
  // The destination can enter another review while this tab's list is open.
  const other = await page.context().newPage();
  await other.goto(destination);
  const otherChapters = other.getByRole("region", {
    name: "Capítulos de la historia",
  });
  await otherChapters.getByRole("button", { name: "Abrir capítulos" }).click();
  await otherChapters
    .getByLabel("Película de otro proyecto")
    .selectOption({ label: "Al mediodía" });
  await choose(async () => {
    await page
      .locator(".returnedChapter")
      .screenshot({ path: info.outputPath("destination-picker.png") });
    await otherChapters
      .getByRole("button", { name: "Preparar vista previa" })
      .click();
    await expect(
      otherChapters.getByRole("button", { name: "Aprobar capítulo" }),
    ).toBeVisible();
  });
  await expect(chapters.getByRole("alert")).toContainText(
    "La historia o la exportación cambió",
  );
  await expect(next).toHaveCount(0);
  await expect(
    chapters.getByRole("button", { name: "Aprobar capítulo" }),
  ).toHaveCount(0);
  await chapters
    .getByRole("link", { name: "Volver a la película del aporte" })
    .click();
  await handoff.click();
  const destinations = page.getByLabel("Historia de destino");
  await expect(
    destinations.getByRole("option", { name: "Al mediodía" }),
  ).toHaveCount(1);
  await expect(
    destinations.getByRole("option", { name: /El patio al amanecer/ }),
  ).toHaveCount(0);
  await otherChapters.getByRole("button", { name: "Aprobar capítulo" }).click();
  await expect(
    otherChapters.getByRole("heading", { name: "Historia aprobada" }),
  ).toBeVisible();
  await other.close();
  await page.reload();
  await choose();
  await expect(chapters.getByLabel("Exportación de apertura")).toHaveCount(0);
  await expect(next).toHaveValue(sourceId);
  await expect(chapters.getByLabel("Exportación del capítulo")).toHaveValue(
    "1-" + edition,
  );
  await expect(credit).toHaveValue("");
  await expect(chapters).not.toContainText(privateCredit);
  await expect(chapters).not.toContainText(privateAccount);
  await expect(
    chapters.getByRole("button", { name: "Aprobar capítulo" }),
  ).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await chapters
    .locator("form")
    .screenshot({ path: info.outputPath("chapter-form.png") });
  // A copied or refreshed route must not reapply a return from another visit.
  await page.reload();
  await chapters.getByRole("button", { name: "Abrir capítulos" }).click();
  await expect(next).toHaveValue("");
  await page.goBack();
  await choose();
  await prepare.click();
  const approve = chapters.getByRole("button", { name: "Aprobar capítulo" });
  await expect(approve).toBeVisible();
  await expect(chapters).not.toContainText(privateCredit);
  await chapters.getByRole("button", { name: "Descartar propuesta" }).click();
  await expect(next).toHaveValue("");
  await page.goto(source);
  await choose();
  await credit.fill("Cámara del patio");
  await chapters.getByLabel("Título del capítulo").fill("Después de la siesta");
  // A newer export becomes available while the owner is writing the credit.
  // The form still refers to the colour film seen when handing it off.
  const editor = await page.context().newPage();
  await editor.goto(source);
  await editor.getByRole("link", { name: "Montaje", exact: true }).click();
  await editor.getByText("Color, fundidos y títulos").click();
  await editor.getByRole("combobox", { name: /^Color/ }).selectOption("silver");
  await editor.getByRole("button", { name: "Guardar y exportar" }).click();
  const publication = editor.getByRole("status", {
    name: "Película exportada",
  });
  await expect(
    publication.getByRole("link", { name: "Ver versión 2" }),
  ).toBeVisible({ timeout: 90000 });
  await editor.close();
  const editionField = chapters.getByLabel("Exportación del capítulo");
  await expect(
    editionField.getByRole("option", { name: /Versión 2.*Actual/ }),
  ).toHaveCount(1, { timeout: 20000 });
  await expect(editionField).toHaveValue("1-" + edition);
  await expect(credit).toHaveValue("Cámara del patio");
  await prepare.click();
  await expect(
    chapters.getByRole("button", { name: /Después de la siesta/ }),
  ).toContainText("Cámara del patio");
  // Keep a record of any stale player that briefly appeared while approval
  // was being read back. A click there would start the two-chapter cut.
  await chapters.evaluate((box) => {
    const monitor = new MutationObserver(() => {
      if (box.querySelectorAll("video").length > 1)
        box.setAttribute("data-double-preview", "yes");
    });
    monitor.observe(box, { childList: true, subtree: true });
  });
  await approve.click();
  await expect(approve).toHaveCount(0);
  await expect(chapters.getByLabel("Versión de la historia")).toHaveValue("3");
  await expect(chapters).not.toHaveAttribute("data-double-preview", "yes");
  const player = chapters.locator("video");
  await chapters
    .getByRole("button", { name: /1 El patio al amanecer/ })
    .click();
  await expect(player).toHaveAttribute(
    "aria-label",
    "Capítulo 2 · Al mediodía",
    { timeout: 12000 },
  );
  await expect(player).toHaveAttribute(
    "aria-label",
    "Capítulo 3 · Después de la siesta",
    { timeout: 12000 },
  );
  await expect
    .poll(() => player.evaluate((v: HTMLVideoElement) => v.ended), {
      timeout: 12000,
    })
    .toBe(true);
  await expect(player).toHaveJSProperty("muted", false);
  const download = chapters.getByRole("link", { name: /Descargar capítulo 3/ });
  const response = await request.get((await download.getAttribute("href"))!);
  expect(response.ok()).toBe(true);
  const chapterBytes = await response.body();
  expect(digest(chapterBytes)).toBe(exported);
  expect(digest(readFileSync(original))).toBe(sourceHash);
  expect(digest(readFileSync(acceptedOriginal))).toBe(sourceHash);
  await page.goto(source);
  await handoff.click();
  await expect(
    destinations.getByRole("option", { name: "Al mediodía" }),
  ).toHaveCount(1);
  await expect(
    destinations.getByRole("option", { name: /El patio al amanecer/ }),
  ).toHaveCount(0);
  await page.getByRole("link", { name: "Clips", exact: true }).click();
  await page.getByText("Aportes familiares", { exact: true }).click();
  const notebook = page.getByRole("region", {
    name: "Créditos y relatos familiares",
  });
  await expect(notebook).toContainText(privateCredit);
  await expect(notebook).toContainText(privateAccount);
  await expect(notebook).not.toContainText("Cámara del patio");
  expect(external).toEqual([]);
});
