import { expect, test, type Page } from "@playwright/test";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";
import { DatabaseSync } from "node:sqlite";

function savedProject(page: Page, root: string) {
  const db = new DatabaseSync(join(root, "jobs.sqlite"), { readOnly: true });
  try {
    const id = new URL(page.url()).pathname.split("/").pop()!;
    const row = db.prepare("SELECT data FROM projects WHERE id=?").get(id);
    return JSON.parse(String(row?.data));
  } finally {
    db.close();
  }
}

test("al reabrir un álbum elijo qué fotos entran en este montaje", async ({
  page,
}) => {
  const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const other = mkdtempSync(join(IMPORT_ROOT, "Álbum sin importar "));
  writeFileSync(join(other, "foto.png"), "fixture");
  writeFileSync(join(other, "toma.mov"), "fixture");
  const open = () => page.getByText("Nuevo proyecto", { exact: true }).click();
  const folder = page.getByLabel("Carpeta de vídeos");
  const photos = page.getByLabel(/Incluir fotos/);
  const create = page.getByRole("button", { name: "Crear montaje" });
  const summary = page.getByRole("status", { name: "Selección del proyecto" });
  const mode = page.getByRole("combobox", { name: "Modo", exact: true });
  try {
    await page.goto("/");
    await open();
    await page.getByLabel("Seleccionar archivos").setInputFiles([
      {
        name: "postal.jpg",
        mimeType: "image/jpeg",
        buffer: Buffer.from("fixture"),
      },
      {
        name: "toma.mp4",
        mimeType: "video/mp4",
        buffer: readFileSync(join(IMPORT_ROOT, "Prueba", "A.mp4")),
      },
    ]);
    await expect(page.getByText(/Importación lista/)).toBeVisible();
    const id = await folder.inputValue();
    await expect(photos).toBeChecked();
    await page.reload();
    await open();
    await folder.selectOption(id);
    await expect(photos).toBeChecked({ timeout: 5000 });
    await expect(summary).toContainText("1 foto · 1 vídeo");
    await mode.selectOption("automatic");
    await expect(photos).not.toBeChecked();
    await expect(create).toBeDisabled();
    await photos.check();
    const share = page.getByLabel(/Autorizo enviar muestras/);
    await share.check();
    await folder.selectOption({ label: basename(other) });
    await expect(share).not.toBeChecked();
    await expect(photos).not.toBeChecked();
    await expect(create).toBeDisabled();
    await expect(summary).toContainText("1 foto · 1 vídeo");
    const videos = page.getByRole("radio", { name: "Usar solo los vídeos" });
    await expect(videos).not.toBeChecked();
    await videos.check();
    await expect(photos).not.toBeChecked();
    await expect(summary).toContainText("0 fotos · 1 vídeo");
    await mode.selectOption("manual");
    await folder.selectOption(id);
    await expect(photos).toBeChecked();
    await videos.check();
    await expect(videos).toBeChecked();
    await expect(summary).toContainText("0 fotos · 1 vídeo");
    await page.getByLabel("Nombre del proyecto").fill("Corte de vídeo");
    await page.getByLabel("Pista musical").selectOption("walzer-tender");
    await page.getByLabel("Duración en segundos").fill("2");
    await create.click();
    await page.waitForURL("**/projects/*");
    expect(savedProject(page, WORKSPACE_ROOT)).toMatchObject({
      photos: false,
      mode: "manual",
      consent: false,
      folderId: id,
    });
  } finally {
    rmSync(other, { recursive: true, force: true });
  }
});

test("el álbum confirmado de 1150 archivos conserva sus 1000 fotos en Manual", async ({
  page,
}) => {
  const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAACAAAAAgCAIAAAD8GO2jAAAAKElEQVR4nO3NsQ0AAAzCMP5/un0CNkuZ41wybXsHAAAAAAAAAAAAxR4yw/wuPL6QkAAAAABJRU5ErkJggg==",
    "base64",
  );
  const video = readFileSync(join(IMPORT_ROOT, "Prueba", "A.mp4"));
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await page
    .getByLabel("Seleccionar archivos")
    .setInputFiles(
      Array.from({ length: 1150 }, (_, i) =>
        i < 1000
          ? { name: "recuerdo.png", mimeType: "image/png", buffer: png }
          : { name: "toma.mp4", mimeType: "video/mp4", buffer: video },
      ),
    );
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  const folder = page.getByLabel("Carpeta de vídeos");
  const id = await folder.inputValue();
  await page.reload();
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await folder.selectOption(id);
  const status = page.getByRole("status", { name: "Selección del proyecto" });
  await expect(status).toContainText(
    "Para este montaje · 1000 fotos · 150 vídeos",
  );
  const photos = page.getByLabel(/Incluir fotos/);
  await page.getByRole("radio", { name: "Usar solo los vídeos" }).check();
  await expect(status).toContainText(
    "Para este montaje · 0 fotos · 150 vídeos",
  );
  await photos.check();
  await page.getByLabel("Nombre del proyecto").fill("Álbum completo");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel("Duración en segundos").fill("3");
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await page.waitForURL("**/projects/*");
  expect(savedProject(page, WORKSPACE_ROOT)).toMatchObject({
    photos: true,
    mode: "manual",
    consent: false,
    folderId: id,
  });
});

test("una carpeta solo de fotos exige elegirlas y confirma otra vez si cambia", async ({
  page,
}) => {
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const only = mkdtempSync(join(IMPORT_ROOT, "Fotos anteriores "));
  const empty = mkdtempSync(join(IMPORT_ROOT, "Sin originales "));
  const file = join(only, "retrato.jpg");
  writeFileSync(file, "antes");
  try {
    await page.goto("/");
    await page.getByText("Nuevo proyecto", { exact: true }).click();
    const folder = page.getByLabel("Carpeta de vídeos");
    const create = page.getByRole("button", { name: "Crear montaje" });
    const status = page.getByRole("status", { name: "Selección del proyecto" });
    const photos = page.getByLabel(/Incluir fotos/);
    await folder.selectOption({ label: basename(only) });
    await expect(status).toContainText("1 foto · 0 vídeos");
    await expect(photos).not.toBeChecked();
    await expect(create).toBeDisabled();
    const jump = page.getByRole("button", {
      name: "Revisar la selección de fotos",
    });
    await jump.click({ timeout: 2000 });
    await expect(photos).toBeFocused();
    await expect(photos).not.toBeChecked();
    await photos.check();
    await expect(jump).toHaveCount(0);
    await page.getByLabel("Nombre del proyecto").fill("Retrato");
    await page.getByLabel("Pista musical").selectOption("walzer-tender");
    await page
      .getByRole("combobox", { name: "Modo", exact: true })
      .selectOption("automatic");
    const share = page.getByLabel(/Autorizo enviar muestras/);
    await share.check();
    writeFileSync(file, "cambió la foto");
    await create.click();
    await expect(page.getByRole("alert")).toContainText("La carpeta cambió");
    await expect(photos).not.toBeChecked();
    await expect(share).not.toBeChecked();
    await expect(create).toBeDisabled();
    await expect(jump).toBeVisible();
    await folder.selectOption({ label: basename(empty) });
    await expect(status).toContainText(
      "Esta carpeta no contiene fotos ni vídeos compatibles.",
    );
    await expect(create).toBeDisabled();
    await expect(jump).toHaveCount(0);
  } finally {
    rmSync(only, { recursive: true, force: true });
    rmSync(empty, { recursive: true, force: true });
  }
});

for (const [width, height] of [
  [320, 720],
  [390, 844],
  [1344, 844],
]) {
  test(
    "nuevo proyecto muestra los originales antes de la música y devuelve el foco a " +
      width +
      " px",
    async ({ page }) => {
      const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
      const folder = mkdtempSync(join(IMPORT_ROOT, "Fotos del invierno "));
      try {
        writeFileSync(join(folder, "postal.png"), "prueba");
        writeFileSync(join(folder, "toma.mov"), "prueba");
        await page.setViewportSize({ width, height });
        await page.goto("/");
        const opener = page.getByRole("button", {
          name: "Nuevo proyecto",
          exact: true,
        });
        await opener.focus();
        await page.keyboard.press("Enter");
        const dlg = page.getByRole("dialog");
        const source = dlg.getByLabel("Carpeta de vídeos");
        await source.selectOption({ label: basename(folder) });
        const info = dlg.getByRole("status", {
          name: "Selección del proyecto",
        });
        await expect(info).toContainText("1 foto · 1 vídeo");
        await dlg.evaluate((d) => (d.scrollTop = 0));
        await expect(info).toBeInViewport({ ratio: 1, timeout: 1800 });
        const choice = dlg.getByRole("group", { name: "Qué incluir" });
        const photos = choice.getByRole("radio", { name: /Incluir fotos/ });
        const videos = choice.getByRole("radio", {
          name: "Usar solo los vídeos",
        });
        await expect(photos).toBeInViewport({ ratio: 1 });
        await expect(videos).toBeInViewport({ ratio: 1 });
        await expect(videos).not.toBeChecked();
        await expect(dlg).toHaveAccessibleName("Nuevo proyecto", {
          timeout: 3000,
        });
        await expect(photos).not.toBeChecked();
        const jump = dlg.getByRole("button", {
          name: "Decidir si incluir las fotos",
        });
        const submit = dlg.getByRole("button", { name: "Crear montaje" });
        await submit.scrollIntoViewIfNeeded();
        await expect(submit).toBeDisabled();
        await expect(jump).toBeInViewport({ ratio: 1, timeout: 2000 });
        await expect(submit).toHaveAccessibleDescription(
          "Decidir si incluir las fotos",
        );
        await jump.focus();
        await page.keyboard.press("Enter");
        await expect(photos).toBeFocused();
        await expect(photos).toBeInViewport({ ratio: 1 });
        await expect(videos).toBeInViewport({ ratio: 1 });
        await expect(photos).not.toBeChecked();
        await expect(videos).not.toBeChecked();
        await expect(submit).toBeDisabled();
        await page.keyboard.press("Space");
        await expect(jump).toHaveCount(0);
        await expect(submit).toHaveAccessibleDescription("");
        await expect(photos).toBeChecked();
        await expect(videos).not.toBeChecked();
        await page.keyboard.press("ArrowDown");
        await expect(videos).toBeChecked();
        await expect(photos).not.toBeChecked();
        await expect(info).toContainText(
          "Para este montaje · 0 fotos · 1 vídeo",
        );
        await page.keyboard.press("ArrowUp");
        await expect(photos).toBeChecked();
        await expect(videos).not.toBeChecked();
        await expect(info).toContainText(
          "Para este montaje · 1 foto · 1 vídeo",
        );
        await expect(
          dlg.getByRole("button", { name: "Crear montaje" }),
        ).toBeEnabled();
        const create = dlg.getByRole("button", { name: "Crear montaje" });
        await create.scrollIntoViewIfNeeded();
        const close = dlg.getByRole("button", { name: "Cerrar", exact: true });
        await expect(close).toBeInViewport({ ratio: 1 });
        await expect(
          dlg.getByRole("heading", { name: "Nuevo proyecto" }),
        ).toBeInViewport({ ratio: 1 });
        expect(await dlg.evaluate((d) => d.scrollWidth - d.clientWidth)).toBe(
          0,
        );
        await page.keyboard.press("Escape");
        await expect(opener).toBeFocused();
        await page.keyboard.press("Enter");
        await expect(
          dlg.getByRole("button", { name: /Arrastra archivos/ }),
        ).toBeFocused({ timeout: 3000 });
        await close.click();
        await expect(opener).toBeFocused();
      } finally {
        rmSync(folder, { recursive: true, force: true });
      }
    },
  );
}
