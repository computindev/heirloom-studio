import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { phraseLibrary, phraseProject } from "./phrase-library";

test("the owner reviews a selected phrase, takes a readable copy and restores it offline", async ({
  page,
  baseURL,
}, testInfo) => {
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const bytes = execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=green:s=96x64:r=30:d=4",
    "-f",
    "lavfi",
    "-i",
    "sine=r=48000:d=4",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-c:a",
    "aac",
    "-f",
    "mp4",
    "-movflags",
    "frag_keyframe+empty_moov",
    "pipe:1",
  ]);
  phraseLibrary(WORKSPACE_ROOT, bytes);
  const outside: string[] = [];
  await page.route("**/*", (route) => {
    if (new URL(route.request().url()).origin === new URL(baseURL!).origin)
      return route.continue();
    outside.push(route.request().url());
    return route.abort();
  });
  await page.goto("/projects/" + phraseProject + "/catalog#recuerdos");
  const transfer = page
    .locator("details")
    .filter({
      has: page.locator(":scope > summary", {
        hasText: "Copiar o recuperar frases marcadas",
      }),
    })
    .last();
  await transfer.locator(":scope > summary").click();
  await transfer.getByRole("checkbox", { name: /Pasa el pan/ }).check();
  await expect(
    transfer.getByRole("checkbox", { name: /Otra cucharada/ }),
  ).not.toBeChecked();
  const [reviewResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === "POST" &&
        !!response.request().postData()?.includes("selection"),
    ),
    transfer.getByRole("button", { name: "Revisar copia" }).click(),
  ]);
  expect(reviewResponse.headers()["cache-control"]).toContain("no-store");
  await expect(
    transfer.getByText("Pasa el pan", { exact: true }),
  ).toBeVisible();
  await expect(transfer.getByText(/transcripción completa/)).toBeVisible();
  const download = transfer.getByRole("button", { name: "Descargar frases" });
  await expect(download).toBeDisabled();
  await transfer.getByRole("checkbox", { name: /archivo sin cifrar/ }).check();
  const [saved] = await Promise.all([
    page.waitForEvent("download"),
    download.click(),
  ]);
  const path = testInfo.outputPath("frases.json");
  await saved.saveAs(path);
  const json = readFileSync(path, "utf8");
  expect(json).toContain("Pasa el pan");
  expect(json).not.toMatch(
    /Otra cucharada|La tetera azul|Fuente privada|Evento privado/,
  );
  // Mimic the clean, restored notebook following an ordinary date-only import.
  const notes = page.getByRole("button", {
    name: "Descargar notas",
    exact: true,
  });
  page.once("dialog", (dialog) => dialog.accept());
  const [noteCopy] = await Promise.all([
    page.waitForEvent("download"),
    notes.click(),
  ]);
  const notesPath = testInfo.outputPath("notas.json");
  await noteCopy.saveAs(notesPath);
  expect(readFileSync(notesPath, "utf8")).not.toContain("Pasa el pan");
  await page.getByText("Archivos JSON y privacidad", { exact: true }).click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Borrar notas y preferencias" })
    .click();
  await expect(
    page.getByText("Notas y preferencias eliminadas.", { exact: true }),
  ).toBeVisible();
  await page
    .getByLabel("Importar notas", { exact: true })
    .setInputFiles(notesPath);
  await expect(
    page.getByText("Notas importadas.", { exact: true }),
  ).toBeVisible();
  await transfer.getByLabel("Abrir archivo de frases").setInputFiles(path);
  await expect(
    transfer.getByText("Pasa el pan", { exact: true }),
  ).toBeVisible();
  await expect(
    transfer.getByText("Prueba de frases", { exact: true }),
  ).toBeVisible();
  const restore = transfer.getByRole("button", { name: "Recuperar frases" });
  await expect(restore).toBeDisabled();
  await transfer
    .getByRole("checkbox", { name: /Guardar estas frases/ })
    .check();
  await restore.click();
  await expect(transfer.getByRole("status")).toHaveText("1 frase recuperada.");
  await page.reload();
  await transfer.locator(":scope > summary").click();
  await expect(
    transfer.getByRole("checkbox", { name: /Pasa el pan/ }),
  ).toBeVisible();
  await expect(
    transfer.getByRole("checkbox", { name: /Otra cucharada/ }),
  ).toHaveCount(0);
  expect(outside).toEqual([]);
});
