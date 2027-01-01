import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("al desplazar la grabación compruebo la imagen y recupero una vista incompleta", async ({
  page,
}) => {
  const env = JSON.parse(process.env.HS_TEST_ENV!);
  const album = "Las tres tomas";
  const folder = join(env.IMPORT_ROOT, album);
  mkdirSync(folder, { recursive: true });
  const film = (seconds: number, out: string) =>
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "testsrc2=s=160x90:r=30",
      "-t",
      String(seconds),
      "-threads",
      "1",
      "-an",
      "-movflags",
      "+faststart",
      "-y",
      out,
    ]);
  film(6, join(folder, "La plaza.mp4"));
  const bad = join(env.WORKSPACE_ROOT, "parcial.mp4");
  film(2, bad);
  await page.setViewportSize({ width: 320, height: 600 });
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill(album);
  await page.getByLabel("Carpeta de vídeos").selectOption({ label: album });
  await page
    .getByLabel("Pista musical")
    .selectOption({ label: "Conservar el silencio original" });
  await page.getByLabel("Duración en segundos").fill("3");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await button("Crear montaje").click();
  // A different film on Home can already have an “Editar montaje” link.
  await expect(page).toHaveURL(/\/projects\/[\da-f-]+\/?$/);
  const edit = page.getByText("Editar montaje", { exact: true });
  await expect(edit).toBeVisible();
  const id = page.url().split("/projects/")[1].split("/")[0];
  const manifest = (): Project =>
    JSON.parse(
      readFileSync(join(env.WORKSPACE_ROOT, id, "manifest.json"), "utf8"),
    );
  await expect.poll(() => manifest().run.status).toBe("succeeded");
  const original = manifest();
  const url = "**/api/media/" + id + "/" + original.catalog!.clips[0].proxyId;
  await page.route(url, (r) =>
    r.fulfill({ status: 200, path: bad, contentType: "video/mp4" }),
  );
  await edit.click();
  const toggle = page.getByText("Elegir otro tramo de la grabación", {
    exact: true,
  });
  await toggle.press("Enter");
  const first = page.getByLabel("Inicio en el original"),
    apply = button("Probar este tramo");
  await first.fill("0:01");
  const retry = button("Reintentar vista");
  await expect(retry).toBeVisible({ timeout: 10000 });
  await expect(apply).toBeDisabled();
  expect(manifest().revision).toBe(original.revision);
  await page.unroute(url);
  await retry.press("Enter");
  await expect(first).toBeFocused();
  await expect(apply).toBeEnabled();
  for (const value of ["", "-1", "0:60", "3.05"]) {
    await first.fill(value);
    await expect(apply).toBeDisabled();
    await expect(first).toHaveAttribute("aria-invalid", "true");
  }
  await first.fill("1,00");
  await button("Un segundo después").press("Enter");
  const range = page.getByLabel("Buscar otro inicio");
  await expect(range).toHaveValue("60");
  await range.press("End");
  await expect(first).toHaveValue("0:03,00");
  await button("Última").press("Enter");
  await expect(apply).toBeEnabled();
  const last = page.getByLabel("Última imagen del tramo");
  await expect(last).toBeVisible();
  expect(
    await last.evaluate((v: HTMLVideoElement) => v.currentTime),
  ).toBeCloseTo(179.5 / 30, 3);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBe(0);
  await apply.press("Enter");
  await expect(toggle).toBeFocused({ timeout: 3500 });
  await expect(apply).toBeDisabled();
  await button("Deshacer").press("Enter");
  await expect(first).toHaveValue("0:00,00");
  await button("Rehacer").press("Enter");
  await expect(first).toHaveValue("0:03,00");
  expect(manifest().revision).toBe(original.revision);
  await button("Guardar y exportar").click();
  await expect.poll(() => manifest().revision).toBe(original.revision + 1);
  await expect.poll(() => manifest().run.status).toBe("succeeded");
  const saved = manifest();
  expect(saved.edl!.acts.flat().map((e) => [e.inFrame, e.outFrame])).toEqual([
    [90, 120],
    [120, 150],
    [150, 180],
  ]);
  expect(saved.history).toContainEqual(original.output);
});
