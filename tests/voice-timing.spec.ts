import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";

async function openReview(page: Page, info: TestInfo) {
  const memo = info.outputPath("recuerdo.wav");
  const photos = ["red", "green", "blue"].map((color) => {
    const file = info.outputPath(color + ".png");
    execFileSync("ffmpeg", [
      "-v",
      "error",
      "-f",
      "lavfi",
      "-i",
      "color=" + color + ":s=160x90",
      "-frames:v",
      "1",
      "-threads",
      "1",
      file,
    ]);
    return file;
  });
  execFileSync("ffmpeg", [
    "-v",
    "error",
    "-f",
    "lavfi",
    "-i",
    "sine=f=340:d=10:r=48000",
    memo,
  ]);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await page
    .getByRole("button", { name: "Crear con una nota de voz y fotos" })
    .click();
  await page.getByLabel("Nombre de la película").fill("La merienda");
  await page.getByLabel("¿De quién es la voz?").fill("Julia");
  await page.getByLabel("Grabación · WAV").setInputFiles(memo);
  await page.getByLabel("Fotografías · JPG").setInputFiles(photos);
  const review = page.getByRole("button", { name: "Revisar mi historia" });
  await review.click();
  return review;
}

test("una familia escucha, corrige y aprueba los cambios de foto antes de crear", async ({
  page,
}, info) => {
  const imports: string[] = [];
  page.on("request", (req) => {
    if (new URL(req.url()).pathname === "/api/import") imports.push(req.url());
  });
  const review = await openReview(page, info);
  const player = page.getByLabel("Escuchar la grabación");
  async function seek(seconds: number) {
    await player.evaluate((audio: HTMLAudioElement, at) => {
      audio.currentTime = at;
    }, seconds);
  }
  const consent = page.getByRole("checkbox", { name: /Tengo permiso/ });
  const create = page.getByRole("button", { name: "Crear película local" });
  const manual = page.getByRole("button", {
    name: "Elegir cuándo cambia cada foto",
  });
  const undo = page.getByRole("button", { name: "Deshacer último cambio" });
  const mark = (n: number) =>
    page.getByRole("button", { name: "Marcar entrada de la foto " + n });
  await consent.check();
  await expect(create).toBeEnabled();
  await manual.click();
  await expect(consent).not.toBeChecked();
  await expect(create).toBeDisabled();
  await mark(2).click();
  await expect(page.getByRole("alert")).toContainText("al menos 2 s");
  await seek(2.8);
  await player.evaluate((audio: HTMLAudioElement) => audio.play());
  await mark(2).click();
  await player.evaluate((audio: HTMLAudioElement) => audio.pause());
  await expect(
    page.getByRole("list", { name: "Entradas de las fotos" }),
  ).toContainText(/green.png · [2-6],\d{2} s/);
  await seek(9);
  await mark(3).click();
  await expect(page.getByRole("alert")).toContainText("8,00 s");
  await seek(6.4);
  await mark(3).focus();
  await page.keyboard.press("Enter");
  await expect(consent).toBeEnabled();
  await consent.check();
  await undo.click();
  await expect(consent).not.toBeChecked();
  await expect(create).toBeDisabled();
  await page
    .getByRole("button", { name: "Volver al reparto por igual" })
    .click();
  await expect(manual).toBeVisible();
  await expect(consent).not.toBeChecked();
  await manual.click();
  await seek(2.6);
  await mark(2).click();
  await page.getByRole("button", { name: "Volver a la selección" }).click();
  await page.getByRole("button", { name: "Adelantar green.png" }).click();
  await review.click();
  await expect(manual).toBeVisible();
  await expect(consent).not.toBeChecked();
  await manual.click();
  await seek(2.5);
  await mark(2).click();
  await seek(6.75);
  await mark(3).click();
  await page
    .getByRole("button", { name: "Escuchar desde el principio" })
    .click();
  await expect
    .poll(() =>
      player.evaluate(
        (audio: HTMLAudioElement) => !audio.paused && audio.currentTime > 0,
      ),
    )
    .toBe(true);
  await player.evaluate((audio: HTMLAudioElement) => audio.pause());
  for (const [time, photo] of [
    [2.48, "green.png"],
    [2.5, "red.png"],
    [6.765, "red.png"],
    [6.77, "blue.png"],
  ] as const) {
    await seek(time);
    await expect(page.locator(".voiceCaption")).toContainText(photo);
  }
  expect(
    await page
      .locator(".voiceTiming")
      .evaluate((el) => el.scrollWidth <= el.clientWidth),
  ).toBe(true);
  await consent.check();
  expect(imports).toEqual([]);
  const posted = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/import",
  );
  await create.click();
  const response = await posted;
  expect(response.status()).toBe(200);
  await expect(page).toHaveURL(/\/projects\//);
  const projectId = new URL(page.url()).pathname.split("/").at(-1)!;
  const { WORKSPACE_ROOT } = JSON.parse(process.env.HS_TEST_ENV!);
  const db = new DatabaseSync(join(WORKSPACE_ROOT, "jobs.sqlite"), {
    readOnly: true,
  });
  try {
    const row = db
      .prepare("SELECT data FROM projects WHERE id=?")
      .get(projectId)!;
    expect(JSON.parse(String(row.data)).voiceNote.cuts).toEqual([75, 203]);
  } finally {
    db.close();
  }
});

test("el reparto por igual vuelve a revisión si el navegador cuenta relleno del códec", async ({
  page,
}, info) => {
  await page.addInitScript(() => {
    const duration = Object.getOwnPropertyDescriptor(
      HTMLMediaElement.prototype,
      "duration",
    )!.get!;
    Object.defineProperty(HTMLMediaElement.prototype, "duration", {
      get() {
        return duration.call(this) + 0.2;
      },
    });
  });
  await openReview(page, info);
  const audio = page.getByLabel("Escuchar la grabación");
  const checkPhoto = async (name: string) => {
    await audio.evaluate((el: HTMLAudioElement) => {
      el.currentTime = 3.35;
    });
    await expect(page.locator(".voiceCaption")).toContainText(name);
  };
  const consent = page.getByRole("checkbox", { name: /Tengo permiso/ });
  const create = page.getByRole("button", { name: "Crear película local" });
  await checkPhoto("red.png");
  await consent.check();
  await create.click();
  await expect(page.getByRole("alert")).toContainText("Escucha de nuevo");
  await expect(consent).not.toBeChecked();
  await expect(create).toBeDisabled();
  await checkPhoto("green.png");
  await consent.check();
  await create.click();
  await expect(page).toHaveURL(/\/projects\//);
});
