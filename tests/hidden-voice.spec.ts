import { expect, test } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

test("la voz se puede escuchar y volver a escuchar antes de crear una película", async ({
  page,
}) => {
  const filters = execFileSync("ffmpeg", ["-hide_banner", "-filters"], {
    encoding: "utf8",
  });
  test.skip(
    !/\bflite\b/.test(filters),
    "La grabación ficticia usa el sintetizador local de FFmpeg.",
  );
  const { IMPORT_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const recording = join(IMPORT_ROOT, "Recuerdo de prueba.mp4");
  execFileSync("ffmpeg", [
    "-y",
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "color=c=navy:s=320x180:r=30:d=18",
    "-f",
    "lavfi",
    "-i",
    "flite=text='Did you bring the blue cup':voice=slt",
    "-f",
    "lavfi",
    "-i",
    "flite=text='Yes I put it on the table':voice=rms",
    "-filter_complex",
    "[1:a][2:a]concat=n=2:v=0:a=1,adelay=9000,apad[a]",
    "-map",
    "0:v",
    "-map",
    "[a]",
    "-t",
    "18",
    "-threads",
    "1",
    recording,
  ]);
  await page.goto("/");
  await page.getByText("Nuevo proyecto").click();
  await page.getByLabel("Nombre del proyecto").fill("La taza azul");
  await page.getByLabel("Seleccionar archivos").setInputFiles(recording);
  await expect(page.getByText(/Importación lista/)).toBeVisible();
  await page.getByLabel("Duración en segundos").fill("8");
  await page.getByLabel("Pista musical").selectOption("walzer-tender");
  await page.getByLabel(/Quiero elegir la historia/).check();
  await page.getByRole("button", { name: "Descubrir historias" }).click();
  const panel = page.getByRole("region", { name: "Historias del álbum" });
  await panel.getByRole("button", { name: "Escuchar la voz" }).click();
  await expect(panel).toContainText(/0:0[89].*grabación original/);
  await expect(panel).toContainText("1 archivo distinto");
  await expect(panel).toContainText("1 tramo continuo de vídeo");
  const replay = panel.getByRole("button", { name: "Ir a la voz" });
  const video = panel.getByLabel("Prueba de montaje");
  const sourceTime = () =>
    video.evaluate((element: HTMLVideoElement) => element.currentTime);
  await replay.click();
  await expect(
    panel.getByRole("button", { name: "Pausar montaje" }),
  ).toBeVisible();
  await expect(video).toHaveJSProperty("muted", false);
  await expect(panel.locator("audio")).toHaveJSProperty("muted", true);
  await expect.poll(sourceTime).toBeGreaterThan(10);
  await panel.getByRole("button", { name: "Pausar montaje" }).click();
  await replay.click();
  await expect.poll(sourceTime).toBeLessThan(9.7);
  await expect.poll(sourceTime).toBeGreaterThan(10);
  await panel.getByRole("button", { name: "Tal como llegó" }).click();
  await expect(
    panel.getByRole("button", { name: "Reproducir montaje" }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Ver la exportación" }),
  ).toHaveCount(0);
});
