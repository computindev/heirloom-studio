import { test, expect } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("elige otra foto del cierre al ver el montaje y recupera el mismo corte", async ({
  page,
}) => {
  test.setTimeout(180000);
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
    png("B.png", "gold"),
    {
      name: "C.mp4",
      mimeType: "video/mp4",
      buffer: readFileSync(join(env.IMPORT_ROOT, "Prueba", "B.mp4")),
    },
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
  const before = saved();
  const cuts = before.edl!.acts.flat();
  const catalog = before.catalog!.clips;
  const original = catalog.find((c) => c.clipId === cuts[2].clipId)!;
  const alt = catalog.find(
    (c) => c.photo && !cuts.some((s) => s.clipId === c.clipId),
  )!;
  expect(original.photo).toBe(true);
  await page.getByRole("link", { name: "Montaje", exact: true }).click();
  const bench = page.locator(".bench");
  const button = (name: string) =>
    bench.getByRole("button", { name, exact: true });
  const shots = bench.locator(".filmstrip a");
  await shots.last().click();
  const range = bench.getByRole("slider", { name: "Posición del montaje" });
  await range.focus();
  await range.press("ArrowRight");
  const position = await range.inputValue();
  const open = button("Comparar fotos");
  const dialog = page.getByRole("dialog", { name: "Toma 3 · Comparar fotos" });
  const radio = dialog.getByRole("radio", {
    name: "Foto " + (catalog.indexOf(alt) + 1),
    exact: true,
  });
  await page.setViewportSize({ width: 360, height: 780 });
  await open.focus();
  await open.press("Enter");
  await expect(dialog.getByRole("radio", { checked: true })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("img")).toHaveAttribute(
    "src",
    new RegExp(alt.keyframeIds[0] + "$"),
  );
  expect((await dialog.getByRole("img").boundingBox())!.width).toBeGreaterThan(
    300,
  );
  await page.keyboard.press("Escape");
  await expect(open).toBeFocused();
  await expect(button("Deshacer")).toBeDisabled();
  await expect(range).toHaveValue(position);
  await open.press("Enter");
  await radio.check();
  const use = dialog.getByRole("button", { name: "Usar en esta toma" });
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
