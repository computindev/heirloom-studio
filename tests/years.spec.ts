import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

test("una conexión privada entre años se puede ver, corregir, descartar y recuperar", async ({
  page,
}) => {
  test.setTimeout(190000);
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const pictures = [40, 190, 260, 330].map((hue) => ({
    name: "Foto" + hue + ".png",
    mimeType: "image/png",
    buffer: execFileSync("ffmpeg", [
      "-loglevel",
      "error",
      "-f",
      "lavfi",
      "-i",
      "smptebars=s=640x360",
      "-vf",
      "hue=h=" + hue,
      "-frames:v",
      "1",
      "-threads",
      "1",
      "-f",
      "image2pipe",
      "-vcodec",
      "png",
      "-",
    ]),
  }));
  const files = [
    ...pictures.slice(0, 2),
    {
      name: "Paseo.mp4",
      mimeType: "video/mp4",
      buffer: readFileSync(join(IMPORT_ROOT, "Prueba", "B.mp4")),
    },
    ...pictures.slice(2),
  ];
  const entries = files.map(({ buffer }, i) => ({
    sourceHash: createHash("sha256").update(buffer).digest("hex"),
    year: [1995, 1990, 2000, 1980, 1980][i],
    event: "Feria de prueba",
    evidence: "Álbum privado " + (i + 1),
  }));
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Años de prueba");
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  await expect(
    page.getByRole("region", { name: "Historias del álbum" }),
  ).toBeVisible({ timeout: 90000 });
  await page.getByRole("link", { name: "Clips" }).click();
  await page.getByText("Recuerdos entre años").click();
  const project = page.url();
  const idea = page.getByRole("region", { name: "Historia sugerida" });
  const home = page.getByRole("complementary", { name: "Recuerdo entre años" });
  const optIn = page.getByLabel(/Sugerir en Inicio/);
  const importer = page.getByLabel("Importar notas");
  const load = (content: unknown[]) =>
    importer.setInputFiles({
      name: "notas.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ version: 1, entries: content })),
    });
  await expect(optIn).not.toBeChecked();
  await load([entries[0], { ...entries[1], sourceHash: "a".repeat(64) }]);
  await expect(page.getByRole("alert")).toContainText("catálogo");
  await expect(page.getByText(/0 notas privadas/)).toBeVisible();

  const notebook = page.getByText("Recuerdos entre años");
  const originals = page.getByRole("combobox", {
    name: "Original",
    exact: true,
  });
  const evidence = page.getByLabel(/Fuente de la fecha/);
  const discardDraft = page.getByRole("button", { name: "Descartar borrador" });
  const saveChanges = page.getByRole("button", { name: "Guardar cambios" });
  await page.getByRole("button", { name: "Añadir nota", exact: true }).click();
  await originals.selectOption(entries[0].sourceHash);
  await page.getByLabel("Año", { exact: true }).fill("1988");
  await page.getByLabel("Evento", { exact: true }).fill("Evento en borrador");
  await evidence.fill("Borrador del primer original");
  await page.getByLabel("Precisión de la fecha").selectOption("approximate");
  await originals.selectOption(entries[1].sourceHash);
  await evidence.fill("Borrador del segundo original");
  await notebook.click();
  await expect(notebook).toContainText("2 borradores sin guardar");
  await expect(evidence).toHaveCount(0);
  await notebook.click();
  await page.getByText("Fechas y fuentes de los originales").click();
  await expect(evidence).toHaveValue("Borrador del segundo original");
  await discardDraft.click();
  await expect(evidence).toHaveValue("");
  await originals.selectOption(entries[0].sourceHash);
  await expect(evidence).toHaveValue("Borrador del primer original");
  await expect(page.getByLabel("Año", { exact: true })).toHaveValue("1988");
  await expect(page.getByLabel("Precisión de la fecha")).toHaveValue(
    "approximate",
  );
  const warning = page.waitForEvent("dialog", { timeout: 8000 });
  const leave = page
    .getByRole("link", { name: "Resumen", exact: true })
    .click();
  const dialog = await warning;
  expect(dialog.type()).toBe("beforeunload");
  await dialog.dismiss();
  await leave;
  await expect(page).toHaveURL(project);
  expect(
    await page.evaluate(() =>
      [sessionStorage, localStorage].some((storage) =>
        Object.values(storage).some((value) =>
          value.includes("Borrador del primer original"),
        ),
      ),
    ),
  ).toBe(false);

  await page.setViewportSize({ width: 375, height: 810 });
  await load(entries.slice(0, 2));
  await expect(page.getByRole("alert")).toContainText(
    "La nota guardada cambió",
  );
  await expect(saveChanges).toBeDisabled();
  await expect(evidence).toHaveValue("Borrador del primer original");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  await discardDraft.click();
  await expect(evidence).toHaveValue(entries[0].evidence);
  await page.setViewportSize({ width: 1280, height: 720 });

  await evidence.fill("Borrador con otra pestaña abierta");
  const otherTab = await page.context().newPage();
  await otherTab.goto(project);
  await otherTab.getByText("Recuerdos entre años").click();
  await otherTab
    .getByRole("button", { name: "Añadir nota", exact: true })
    .click();
  await otherTab
    .getByRole("combobox", { name: "Original", exact: true })
    .selectOption(entries[0].sourceHash);
  const fromOtherTab = "Álbum actualizado en otra pestaña";
  await otherTab.getByLabel(/Fuente de la fecha/).fill(fromOtherTab);
  await otherTab.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(
    otherTab.getByText("Nota guardada.", { exact: true }),
  ).toBeVisible();
  await otherTab.close();
  if (await saveChanges.isEnabled()) await saveChanges.click();
  await expect(
    page.getByText("La nota guardada cambió. Tu borrador se conserva."),
  ).toBeVisible();
  await expect(saveChanges).toBeDisabled();
  await expect(evidence).toHaveValue("Borrador con otra pestaña abierta");
  await page.getByText("Ver nota guardada", { exact: true }).click();
  await expect(
    page.getByText(fromOtherTab, { exact: true }).last(),
  ).toBeVisible();
  await page.getByRole("button", { name: "Seguir con mi borrador" }).click();
  await expect(saveChanges).toBeEnabled();
  await saveChanges.click();
  await expect(page.getByText("Nota guardada.", { exact: true })).toBeVisible();
  await expect(discardDraft).toHaveCount(0);
  entries[0].evidence = "Borrador con otra pestaña abierta";

  await expect(idea.getByRole("heading")).toHaveText("Feria de prueba");
  await expect(idea.getByRole("listitem").first()).toContainText("1990");
  await expect(idea).toContainText("Posible tradición");
  await page.getByRole("button", { name: "Añadir nota" }).click();
  await page.getByLabel("Año", { exact: true }).fill("2000");
  await page.getByLabel("Mes", { exact: true }).fill("2");
  await page.getByLabel("Día", { exact: true }).fill("29");
  await page.getByLabel("Evento", { exact: true }).fill(entries[2].event);
  await page.getByLabel(/Fuente de la fecha/).fill(entries[2].evidence);
  // The privacy control must not erase an unfinished note.
  await optIn.click();
  await expect(optIn).toBeChecked();
  await expect(page.getByLabel(/Fuente de la fecha/)).toHaveValue(
    entries[2].evidence,
  );
  await optIn.click();
  await expect(optIn).not.toBeChecked();
  await page.getByRole("button", { name: "Guardar nota" }).click();
  await expect(idea).toContainText("3 años");
  await expect(idea).toContainText("29 de febrero de 2000");
  await idea.getByText("Álbum privado 3").click();
  await expect(idea.locator("time")).toHaveText("2000");
  const player = idea.locator("video");
  await expect(player).toHaveJSProperty("muted", true);
  await idea.getByRole("button", { name: "Reproducir montaje" }).click();
  await expect
    .poll(() => player.evaluate((v) => (v as HTMLVideoElement).currentTime))
    .toBeGreaterThan(0.15);
  await idea.getByRole("button", { name: "Pausar montaje" }).click();
  await page.setViewportSize({ width: 375, height: 810 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    375,
  );
  page.once("dialog", async (dialog) => {
    expect(dialog.message()).toContain("privadas sin cifrar");
    await dialog.accept();
  });
  const copy = page.waitForEvent("download");
  await page.getByRole("button", { name: "Descargar notas" }).click();
  const exported = JSON.parse(readFileSync(await (await copy).path(), "utf8"));
  expect(exported).toEqual({
    version: 1,
    entries: [entries[0], entries[1], { ...entries[2], month: 2, day: 29 }],
  });
  await optIn.click();
  await expect(optIn).toBeChecked();
  await page.goto("/");
  await expect(home).toContainText("3 años");
  await expect(home).not.toContainText("Feria de prueba");
  await expect(home).not.toContainText("Álbum privado");
  await home.getByRole("button", { name: "Ver juntos" }).click();
  await expect(idea.getByRole("heading")).toHaveText("Feria de prueba");
  await idea.getByRole("button", { name: "Descartar esta idea" }).click();
  await expect(idea).toHaveCount(0);
  await page.reload();
  await expect(page.getByText(/3 notas privadas/)).toBeVisible();
  await expect(idea).toHaveCount(0);
  await page
    .getByRole("button", { name: /Restaurar ideas descartadas/ })
    .click();
  await idea
    .getByRole("button", { name: /Corregir clip/ })
    .last()
    .click();
  await page.getByLabel(/Excluir esta nota de las ideas/).check();
  await page.getByRole("button", { name: "Guardar cambios" }).click();
  await expect(idea.getByRole("listitem")).toHaveCount(2);
  await expect(page.getByText(/3 notas privadas/)).toBeVisible();
  await idea
    .getByRole("button", { name: /Corregir clip/ })
    .first()
    .click();
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Eliminar nota" }).click();
  await expect(idea).toHaveCount(0);
  await page.getByText("Archivos JSON y privacidad").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Borrar notas y preferencias" })
    .click();
  await expect(optIn).not.toBeChecked();
  await load(exported.entries);
  await expect(idea.getByRole("listitem")).toHaveCount(3);
  await optIn.click();
  await expect(optIn).toBeChecked();
  await page.goto("/");
  await home.getByRole("button", { name: "Descartar" }).click();
  await expect(home).toHaveCount(0);
  await page.goto(project);
  await page.getByText("Recuerdos entre años").click();
  await expect(page.getByText(/Restaurar ideas descartadas/)).toBeVisible();
  await expect(idea).toHaveCount(0);

  await page.getByText("Archivos JSON y privacidad").click();
  page.once("dialog", (dialog) => dialog.accept());
  await page
    .getByRole("button", { name: "Borrar notas y preferencias" })
    .click();
  await expect(page.getByText(/0 notas privadas/)).toBeVisible();
  await load([
    ...entries.slice(0, 2),
    ...entries.slice(2).map((entry) => ({ ...entry, event: "Otra reunión" })),
  ]);
  const ideas = page.getByRole("combobox", { name: "Ideas para explorar" });
  const id = await ideas
    .getByRole("option", { name: /Feria de prueba/ })
    .getAttribute("value");
  await ideas.selectOption(id!);
  await idea.getByRole("button", { name: "Descartar esta idea" }).click();
  await expect(
    page.getByText("Esta idea ya no está disponible en Clips."),
  ).toBeVisible();
  await page.goto(project + "#recuerdos-" + id);
  await page.reload();
  await expect(
    page.getByText("Esta idea ya no está disponible en Clips."),
  ).toBeVisible();
  await expect(idea).toHaveCount(0);
  await ideas.selectOption({ label: "Otra reunión · 1980–2000" });
  await expect(idea.getByRole("heading")).toHaveText("Otra reunión");
  await expect(idea).toContainText("no permiten saber cuál fue primero");

  await page
    .getByRole("link", { name: "Comparar un lugar entre años" })
    .click();
  await expect(idea).toHaveCount(0);
  await expect(
    page.getByText(/Para comparar un lugar, anota su nombre/),
  ).toBeVisible();
  await page.getByRole("button", { name: "Revisar notas" }).click();
  const place = page.getByLabel("Lugar confirmado", { exact: true });
  for (const original of entries.slice(0, 2)) {
    await originals.selectOption(original.sourceHash);
    await place.fill("Patio del Olmo");
    await evidence.fill(original.evidence + ". Lugar en el pie de foto.");
    await saveChanges.click();
    await expect(discardDraft).toHaveCount(0);
  }
  await page.goto(project + "#lugares");
  await page.reload();
  await expect(idea.getByRole("heading")).toHaveText("Patio del Olmo");
  const pair = idea.getByRole("group", { name: "El lugar en dos años" });
  await expect(pair.locator("figcaption")).toHaveText(["1990", "1995"]);
  await expect(idea.getByRole("listitem")).toHaveCount(2);
  await expect(idea).toContainText("Lugar en el pie de foto");
  await expect(idea.getByText("Probar con música")).toBeVisible();
  await idea.getByRole("button", { name: "Descartar esta idea" }).click();
  await expect(idea).toHaveCount(0);
  await page
    .getByRole("button", { name: /Restaurar ideas descartadas/ })
    .click();
  await expect(idea.getByRole("heading")).toHaveText("Patio del Olmo");
  await idea
    .getByRole("button", { name: /Corregir clip/ })
    .first()
    .click();
  await place.fill("Patio del Pino");
  await saveChanges.click();
  await expect(idea).toHaveCount(0);
  await page.getByRole("link", { name: "Ver todas las ideas" }).click();
  await expect(
    ideas.getByRole("option", { name: /Feria de prueba/ }),
  ).toHaveCount(1);
});
