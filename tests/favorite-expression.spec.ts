import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("comparar dos miradas antes de crear la película conserva la voz", async ({
  page,
}, testInfo) => {
  test.skip(
    !/\bflite\b/.test(
      execFileSync("ffmpeg", ["-hide_banner", "-filters"], {
        encoding: "utf8",
      }),
    ),
    "La voz ficticia requiere flite.",
  );
  const { IMPORT_ROOT, WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const make = (name: string, ...args: string[]) => {
    const file = join(IMPORT_ROOT, name);
    execFileSync("ffmpeg", [
      "-y",
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      ...args,
      "-threads",
      "1",
      file,
    ]);
    return file;
  };
  // The toy looks left, then right. Each half-row still has the same mean.
  const gaze = (x: number) =>
    "color=c=coral:s=320x180" +
    [60, 180]
      .map(
        (left) =>
          ",drawbox=x=" +
          left +
          ":y=40:w=80:h=60:c=white:t=fill,drawbox=x=" +
          (left + x) +
          ":y=50:w=40:h=40:c=black:t=fill",
      )
      .join("") +
    ",drawbox=x=120:y=130:w=80:h=10:c=black:t=fill";
  const files = [
    gaze(0),
    gaze(40),
    "color=c=teal:s=320x180",
    "color=c=teal:s=320x180,drawbox=x=0:y=170:w=320:h=10:c=white:t=fill",
    gaze(20),
    // A half stripe sits within the signature tolerance of both teal cards.
    "color=c=teal:s=320x180,drawbox=x=0:y=170:w=160:h=10:c=white:t=fill",
  ].map((filter, i) => make("look-" + i + ".png", filter, "-frames:v", "1"));
  files.push(
    make(
      "reply.mp4",
      "color=c=navy:s=320x180:r=30:d=3",
      "-f",
      "lavfi",
      "-i",
      "flite=text='Did you bring the blue cup':voice=slt",
      "-af",
      "adelay=400,apad",
      "-t",
      "3",
    ),
  );
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("Dos miradas");
  await page.getByLabel("Seleccionar archivos").setInputFiles(files);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("8");
  await page.getByLabel("Pista musical").selectOption({ label: "Test.wav" });
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  const panel = page.getByRole("region", { name: "Historias del álbum" });
  const voice = panel.getByRole("button", { name: "Una voz para empezar" });
  await voice.click();
  const root = join(WORKSPACE_ROOT, new URL(page.url()).pathname.split("/")[2]);
  const manifest = (): Project =>
    JSON.parse(readFileSync(join(root, "manifest.json"), "utf8"));
  const before = manifest();
  const [first, second] = before.catalog!.clips;
  const expected = before.stories!.find((s) => s.kind === "voice")!.edl;
  expect(first.signature).toBe(second.signature);
  expect(first.sourceHash).not.toBe(second.sourceHash);
  expect(expected.acts[0][0].clipId).toBe(first.clipId);
  expect(expected.acts.flat()[1]).toMatchObject({
    keepOriginalAudio: true,
    muteMusic: true,
  });
  await page.setViewportSize({ width: 320, height: 720 });
  await panel.getByText(/Comparar fotos parecidas/).click();
  const monitor = panel.getByLabel("Prueba de montaje");
  const choose = panel.getByRole("button", { name: "Foto 2" });
  const large = panel.getByRole("button", { name: "Comparar en grande" });
  const dialog = page.getByRole("dialog", { name: "Toma 1 · Fotos parecidas" });
  const warning = panel.getByText(/Cambios de foto sin guardar/);
  await expect(warning).toHaveCount(0);
  await large.click();
  const displayed = dialog.getByRole("img");
  await expect(dialog.getByRole("radio", { name: "Foto 1" })).toBeFocused();
  await expect(dialog.getByText("Sugerida · En esta toma")).toBeVisible();
  const frame = await displayed.boundingBox();
  expect(frame!.width).toBeGreaterThan(270);
  await page.keyboard.press("ArrowRight");
  await expect(displayed).toHaveAttribute(
    "src",
    new RegExp(second.keyframeIds[0] + "$"),
  );
  await expect(displayed).toHaveCSS("object-fit", "contain");
  await expect(
    dialog.getByText("Alternativa · La toma usa la foto 1"),
  ).toBeVisible();
  expect(await displayed.boundingBox()).toEqual(frame);
  await page.screenshot({ path: testInfo.outputPath("phone.png") });
  await page.keyboard.press("ArrowRight");
  await expect(dialog.getByRole("radio", { name: "Foto 5" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(large).toBeFocused();
  await expect(choose).toHaveAttribute("aria-pressed", "false");
  await expect(warning).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );

  await large.click();
  await dialog.getByRole("radio", { name: "Foto 2" }).check();
  await dialog.getByRole("button", { name: "Usar en esta toma" }).click();
  await expect(large).toBeFocused();
  await expect(choose).toHaveAttribute("aria-pressed", "true");
  await expect(warning).toContainText("Si sales o recargas");
  await expect(monitor).toHaveAttribute(
    "src",
    new RegExp(second.proxyId + "$"),
  );
  await panel.getByRole("button", { name: "Deshacer cambio de foto" }).click();
  await expect(warning).toHaveCount(0);
  await expect(monitor).toHaveAttribute("src", new RegExp(first.proxyId + "$"));

  const group = panel.getByRole("combobox", { name: "Toma para comparar" });
  await group.selectOption("1");
  await panel.getByRole("button", { name: "Foto 6" }).click();
  await group.selectOption("2");
  await expect(
    panel.getByRole("button", { name: /Foto 6.*En otra toma/ }),
  ).toBeDisabled();
  await large.click();
  const shared = page.getByRole("dialog");
  await expect(
    shared.getByRole("radio", { name: /Foto 6.*En otra toma/ }),
  ).toBeDisabled();
  await shared.getByRole("button", { name: "Cerrar" }).click();
  await group.selectOption("1");
  await panel.getByRole("button", { name: "Deshacer cambio de foto" }).click();
  await group.selectOption("0");
  await choose.click();
  await page.reload();
  await voice.click();
  await panel.getByText(/Comparar fotos parecidas/).click();
  await expect(choose).toHaveAttribute("aria-pressed", "false");
  await expect(warning).toHaveCount(0);
  await choose.click();
  await page.setViewportSize({ width: 1280, height: 990 });
  await panel.getByRole("button", { name: "Tal como llegó" }).click();
  await expect(monitor).toHaveAttribute("src", new RegExp(first.proxyId + "$"));
  await expect(warning).toContainText("«Una voz para empezar»");
  await expect(warning).toContainText("solo la historia seleccionada");
  await panel
    .locator(".storyNote")
    .screenshot({ path: testInfo.outputPath("notice.png") });
  await voice.click();
  await expect(monitor).toHaveAttribute(
    "src",
    new RegExp(second.proxyId + "$"),
  );
  await panel.getByText(/Comparar fotos parecidas/).click();
  await large.click();
  await expect(dialog.getByRole("radio", { name: "Foto 2" })).toBeChecked();
  await expect(dialog.getByText("Alternativa · En esta toma")).toBeVisible();
  expect((await displayed.boundingBox())!.width).toBeGreaterThan(750);
  await page.keyboard.press("ArrowLeft");
  await expect(
    dialog.getByText("Sugerida · La toma usa la foto 2"),
  ).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath("desktop.png") });
  await page.keyboard.press("Escape");
  await panel.getByRole("button", { name: "Ir a la voz" }).click();
  await expect(monitor).toHaveJSProperty("muted", false);
  await expect(panel.locator("audio")).toHaveJSProperty("muted", true);
  expect(manifest().edl).toBeUndefined();
  await panel.getByRole("button", { name: "Crear esta película" }).click();
  await expect(
    page.getByRole("heading", { name: "Listo", exact: true }),
  ).toBeVisible({ timeout: 90000 });
  Object.assign(expected.acts[0][0], { clipId: second.clipId });
  expect(manifest().edl).toEqual(expected);
  expect(manifest().qa?.final?.passed).toBe(true);
  // Sample both eyes in the actual MP4. A stale render would look left.
  const image = execFileSync("ffmpeg", [
    "-v",
    "error",
    "-i",
    join(root, "output", "final.mp4"),
    "-frames:v",
    "1",
    "-vf",
    "scale=320:180,format=gray",
    "-f",
    "rawvideo",
    "-",
  ]);
  expect([80, 120, 200, 240].map((x) => image[70 * 320 + x] > 128)).toEqual([
    true,
    false,
    true,
    false,
  ]);
  await page.reload();
  await page.getByRole("link", { name: "Montaje", exact: true }).click();
  await expect(
    page.locator(".filmstrip").getByRole("link").first(),
  ).toHaveAttribute("title", /look-1\.png/);
});
