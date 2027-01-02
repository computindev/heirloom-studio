import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { Project } from "../src/schemas/commands";

test("elige otra foto del cierre al ver el montaje y recupera el mismo corte", async ({
  page,
}, testInfo) => {
  test.setTimeout(180000);
  page.setDefaultTimeout(12000);
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const png = (name: string, color: string) => ({
    name,
    mimeType: "image/png",
    buffer: execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=c=" + color + ":s=160x90",
      "-threads",
      "1",
      "-frames:v",
      "1",
      "-f",
      "image2pipe",
      "-vcodec",
      "png",
      "-",
    ]),
  });
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("El color del cierre");
  await page.getByLabel("Seleccionar archivos").setInputFiles([
    png("A.png", "teal"),
    {
      name: "B.mp4",
      mimeType: "video/mp4",
      buffer: readFileSync(join(env.IMPORT_ROOT, "Prueba", "B.mp4")),
    },
    png("C.png", "gold"),
    png("D.png", "purple"),
    png("E.png", "coral"),
  ]);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("6");
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByRole("button", { name: "Crear montaje" }).click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 90000 });
  const id = new URL(page.url()).pathname.split("/")[2];
  const saved = (): Project =>
    JSON.parse(
      readFileSync(join(env.WORKSPACE_ROOT, id, "manifest.json"), "utf8"),
    );
  await page.getByRole("link", { name: "Montaje", exact: true }).click();
  const bench = page.locator(".bench");
  const button = (name: string) =>
    bench.getByRole("button", { name, exact: true });
  const shots = bench.locator(".filmstrip a");
  await shots.nth(1).click();
  await bench.getByText("Ajuste fino y sonido de la toma").click();
  const microphone = bench.getByRole("button", { name: /Sonido original/ });
  if ((await microphone.getAttribute("aria-pressed")) === "false")
    await microphone.click();
  await button("Proteger esta toma").click();
  await button("Guardar y exportar").click();
  await expect.poll(() => saved().output?.revision, { timeout: 90000 }).toBe(2);
  const before = saved();
  const cuts = before.edl!.acts.flat();
  const catalog = before.catalog!.clips;
  const original = catalog.find((c) => c.clipId === cuts[2].clipId)!;
  expect(original.photo).toBe(true);
  expect(cuts[1].keepOriginalAudio).toBe(true);
  expect(cuts.every((c) => c.locked)).toBe(true);
  await page.getByRole("link", { name: "Vista previa", exact: true }).click();
  const film = page.locator("video").first();
  await film.evaluate((v: HTMLVideoElement) => v.play());
  await expect
    .poll(() => film.evaluate((v: HTMLVideoElement) => v.ended))
    .toBe(true);
  await page.getByRole("link", { name: "Montaje", exact: true }).click();
  await shots.last().click();
  const range = bench.getByRole("slider", { name: "Posición del montaje" });
  await range.focus();
  await range.press("ArrowRight");
  const position = await range.inputValue();
  const open = button("Comparar fotos");
  const dialog = page.getByRole("dialog", { name: "Toma 3 · Comparar fotos" });
  await page.setViewportSize({ width: 360, height: 780 });
  await open.focus();
  await open.press("Enter");
  await expect(dialog.getByRole("radio", { checked: true })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  const choice = dialog.getByRole("radio", { checked: true });
  const label = await choice.evaluate((input: HTMLInputElement) =>
    input.labels?.[0].textContent?.trim(),
  );
  const alt = catalog[Number(label?.match(/^Foto (\d+)$/)?.[1]) - 1];
  expect(alt.photo).toBe(true);
  await expect(choice).toHaveAccessibleDescription(alt.description);
  await expect(dialog.getByRole("img")).toHaveAccessibleDescription(
    alt.description,
  );
  expect(cuts.some((c) => c.clipId === alt.clipId)).toBe(false);
  const radio = dialog.getByRole("radio", { name: label!, exact: true });
  await expect(dialog.getByRole("img")).toHaveAttribute(
    "src",
    new RegExp(alt.keyframeIds[0] + "$"),
  );
  expect((await dialog.getByRole("img").boundingBox())!.width).toBeGreaterThan(
    300,
  );
  await expect(dialog).toContainText("Se mantienen la duración y el sonido.");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  await dialog.screenshot({
    path: testInfo.outputPath("draft-photo-phone.png"),
  });
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await expect(button("Deshacer")).toBeDisabled();
  await expect(range).toHaveValue(position);
  await open.press("Enter");
  await radio.check();
  const use = dialog.getByRole("button", { name: "Usar en esta toma" });
  // Even before polling observes a change in another tab, application must
  // reject a substituted catalog entry. Use only this synthetic project's row.
  const db = new DatabaseSync(join(env.WORKSPACE_ROOT, "jobs.sqlite"));
  const row = db.prepare("SELECT data FROM projects WHERE id=?").get(id)!
    .data as string;
  const update = db.prepare("UPDATE projects SET data=? WHERE id=?");
  try {
    const changed: Project = JSON.parse(row);
    changed.catalog = {
      ...changed.catalog!,
      clips: changed.catalog!.clips.map((c) =>
        c.clipId === alt.clipId ? { ...c, sourceHash: "retired" } : c,
      ) as unknown as NonNullable<Project["catalog"]>["clips"],
    };
    update.run(JSON.stringify(changed), id);
    await use.click();
    await expect(dialog.getByRole("alert")).toContainText("El montaje cambió");
    await expect(dialog.getByRole("alert")).toContainText("catálogo");
  } finally {
    update.run(row, id);
    db.close();
  }
  await page.keyboard.press("Escape");
  await expect(button("Deshacer")).toBeDisabled();
  await open.press("Enter");
  await radio.check();
  // The full size image may still be decoding after the thumbnail is ready.
  // Focusing a disabled button leaves Enter on the radio.
  await expect(use).toBeEnabled();
  await use.focus();
  await use.press("Enter");
  const monitor = bench.getByLabel("Prueba de montaje");
  await expect(monitor).toHaveAttribute("src", new RegExp(alt.proxyId + "$"));
  await expect(range).toHaveValue(position);
  await expect(open).toBeFocused();
  expect(saved().edl).toEqual(before.edl);
  for (const [name, photo] of [
    ["Deshacer", original],
    ["Rehacer", alt],
  ] as const) {
    await button(name).focus();
    await button(name).press("Enter");
    await expect(monitor).toHaveAttribute(
      "src",
      new RegExp(photo.proxyId + "$"),
    );
    await expect(range).toHaveValue(position);
  }
  await page.reload();
  await button("Recuperar borrador").click();
  await shots.last().click();
  await expect(monitor).toHaveAttribute("src", new RegExp(alt.proxyId + "$"));
  await button("Guardar y exportar").click();
  await expect
    .poll(() => saved().output?.revision, { timeout: 90000 })
    .toBe(before.revision + 1);
  const after = saved();
  expect(after.edl!.acts.flat()).toEqual(
    cuts.map((c, i) => ({
      ...c,
      locked: true,
      clipId: i === 2 ? alt.clipId : c.clipId,
    })),
  );
  expect(after.edl!.durationFrames).toBe(before.edl!.durationFrames);
  expect(after.finish).toEqual(
    before.finish ?? {
      title: "",
      credit: "",
      color: "natural",
      dissolve: false,
    },
  );
  await shots.last().click();
  await expect(open).toBeEnabled();
});
