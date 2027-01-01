import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "../src/schemas/commands";

test("comparar dos miradas antes de crear la película conserva la voz", async ({
  page,
}) => {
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
    "color=c=yellow:s=320x180",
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
  await choose.click();
  await expect(choose).toHaveAttribute("aria-pressed", "true");
  await expect(monitor).toHaveAttribute(
    "src",
    new RegExp(second.proxyId + "$"),
  );
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await panel.getByRole("button", { name: "Deshacer cambio de foto" }).click();
  await expect(monitor).toHaveAttribute("src", new RegExp(first.proxyId + "$"));
  await choose.click();
  await page.setViewportSize({ width: 1280, height: 990 });
  await panel.getByRole("button", { name: "Tal como llegó" }).click();
  await expect(monitor).toHaveAttribute("src", new RegExp(first.proxyId + "$"));
  await voice.click();
  await expect(monitor).toHaveAttribute(
    "src",
    new RegExp(second.proxyId + "$"),
  );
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
