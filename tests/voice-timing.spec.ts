import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";

async function openReview(page: Page, info: TestInfo, seconds = 10) {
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
    "sine=f=340:d=" + seconds + ":r=48000",
    memo,
  ]);
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await page.getByText("Nuevo proyecto", { exact: true }).click();
  await page
    .getByRole("button", { name: "Crear con una nota de voz y fotos" })
    .click();
  await expect(
    page
      .getByRole("dialog", { name: "Una historia en voz propia" })
      .getByLabel("Nombre de la película"),
  ).toBeFocused();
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
  await expect(page.locator(".voiceScreen")).toBeInViewport({ ratio: 0.98 });
  await expect(player).toBeInViewport({ ratio: 0.98 });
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

async function overestimate(page: Page) {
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
}
test("el reparto por igual vuelve a revisión si el navegador cuenta relleno del códec", async ({
  page,
}, info) => {
  await overestimate(page);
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

test("una duración corregida sigue vigente al añadir fotos", async ({
  page,
}, info) => {
  await overestimate(page);
  const review = await openReview(page, info, 7.92);
  await page.getByRole("checkbox", { name: /Tengo permiso/ }).check();
  await page.getByRole("button", { name: "Crear película local" }).click();
  await expect(page.getByRole("alert")).toContainText("Escucha de nuevo");
  await page.getByRole("button", { name: "Volver a la selección" }).click();
  await page
    .getByLabel("Fotografías · JPG")
    .setInputFiles(info.outputPath("red.png"));
  await expect(review).toBeDisabled({ timeout: 2500 });
  await expect(page.getByText(/al menos 2 s por foto/)).toBeVisible();
  await page
    .getByRole("button", { name: /Quitar/ })
    .last()
    .click();
  await expect(review).toBeEnabled();
});
test("una marca sobre el relleno se puede corregir sin perder las anteriores", async ({
  page,
}, info) => {
  await overestimate(page);
  await openReview(page, info, 7.92);
  const consent = page.getByRole("checkbox", { name: /Tengo permiso/ });
  const create = page.getByRole("button", { name: "Crear película local" });
  const player = page.getByLabel("Escuchar la grabación");
  await page
    .getByRole("button", { name: "Elegir cuándo cambia cada foto" })
    .click();
  for (const [n, t] of [
    [2, 3.5],
    [3, 6.1],
  ]) {
    await player.evaluate((el: HTMLAudioElement, t) => {
      el.currentTime = t;
    }, t);
    await page
      .getByRole("button", { name: "Marcar entrada de la foto " + n })
      .click();
  }
  await consent.check();
  await create.click();
  await expect(page.getByRole("alert")).toContainText("Escucha de nuevo", {
    timeout: 4500,
  });
  await expect(consent).not.toBeChecked();
  await expect(create).toBeDisabled();
  const entries = page.getByRole("list", { name: "Entradas de las fotos" });
  await expect(entries).toContainText("green.png · 3,50 s");
  await expect(entries).toContainText("blue.png · Por marcar");
  await player.evaluate((el: HTMLAudioElement) => {
    el.currentTime = 5.6;
  });
  await page
    .getByRole("button", { name: "Marcar entrada de la foto 3" })
    .click();
  await consent.check();
  await create.click();
  await expect(page).toHaveURL(/\/projects\//);
});
test("el último instante posible se puede marcar con el teclado sin acertar el fotograma", async ({
  page,
}, info) => {
  await openReview(page, info, 6);
  await page.setViewportSize({ width: 320, height: 568 });
  await page
    .getByRole("button", { name: "Elegir cuándo cambia cada foto" })
    .click();
  for (const n of [2, 3]) {
    const exact = page.getByRole("button", {
      name: "Fijar foto " + n + " en " + (n - 1) * 2 + ",00 s",
    });
    await expect(exact).toBeVisible({ timeout: 1800 });
    await exact.press("Enter");
  }
  await expect(
    page.getByRole("checkbox", { name: /Tengo permiso/ }),
  ).toBeEnabled();
});

test("acercar un detalle deja oír la voz y vuelve a la foto completa sin enviar nada", async ({
  page,
}, info) => {
  const loads: string[] = [];
  page.on("request", (r) => {
    if (new URL(r.url()).pathname === "/api/import") loads.push(r.url());
  });
  await openReview(page, info, 10);
  await page.setViewportSize({ width: 320, height: 568 });
  const player = page.getByLabel("Escuchar la grabación");
  const consent = page.getByRole("checkbox", { name: /Tengo permiso/ });
  const picture = page.locator(".voiceScreen img:visible");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await consent.check();
  await player.evaluate((el: HTMLAudioElement) => {
    el.currentTime = 4.6;
  });
  await expect(page.locator(".voiceCaption")).toContainText("green.png");
  await page.getByText("Acercar un detalle de una foto").press("Enter");
  const which = page.getByLabel("Foto para explorar");
  await expect(which).toHaveValue("1");
  const grid = page.getByRole("group", { name: "Zona de la foto" });
  const verifyMap = async (name: string) => {
    await expect(page.locator(".detailMap img")).toHaveAttribute("alt", name);
    await expect(grid).toBeVisible();
    await expect(grid.getByRole("button")).toHaveCount(9);
    await expect
      .poll(() =>
        page.locator(".detailMap").evaluate((element) => {
          const frame = element.getBoundingClientRect();
          const image = element.querySelector("img")!.getBoundingClientRect();
          const menu = element
            .querySelector("[role=group]")!
            .getBoundingClientRect();
          const width = Math.min(frame.width, (frame.height * 16) / 9);
          return (
            width > 100 &&
            Math.abs(image.width - width) < 1 &&
            Math.abs(image.height - (width * 9) / 16) < 1 &&
            Math.abs(image.x - menu.x) < 1 &&
            Math.abs(image.y - menu.y) < 1 &&
            Math.abs(menu.width - image.width) < 1 &&
            Math.abs(menu.height - image.height) < 1
          );
        }),
      )
      .toBe(true);
  };
  await verifyMap("green.png");
  const choice = button("Arriba a la izquierda");
  await choice.press("Enter");
  await expect(consent).not.toBeChecked();
  await expect(choice).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".voiceDetail [role=status]")).toContainText(
    "4,17 s – 5,83 s",
  );
  await expect(page.locator(".voiceCaption")).toContainText("Detalle");
  await expect(picture).toHaveCSS("transform-origin", "0px 0px");
  await expect(picture).toHaveCSS("transform", "matrix(2.5, 0, 0, 2.5, 0, 0)");
  await expect
    .poll(() =>
      page
        .locator(".voiceStory")
        .evaluate((el) => el.scrollWidth - el.clientWidth),
    )
    .toBeLessThanOrEqual(1);
  await consent.check();
  const menu = page.getByLabel("Zona que quieres ampliar");
  await expect(menu).toHaveValue("0");
  await menu.selectOption({ label: "Abajo a la derecha" });
  await expect(button("Abajo a la derecha")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(consent).not.toBeChecked();
  await expect(choice).toHaveAttribute("aria-pressed", "false");
  await button("Probar con la voz").click();
  await expect(player).toBeInViewport({ ratio: 0.98 });
  await expect(page.locator(".voiceScreen")).toBeInViewport({ ratio: 0.98 });
  await expect
    .poll(() =>
      player.evaluate(
        (el: HTMLAudioElement) =>
          !el.paused && !el.muted && el.currentTime > 3.15,
      ),
    )
    .toBe(true);
  await player.evaluate((el: HTMLAudioElement) => {
    el.pause();
    el.currentTime = 5.94;
  });
  await expect(page.locator(".voiceCaption")).toContainText("green.png");
  await expect(picture).toHaveCSS("transform", "none");
  await consent.check();
  await button("Quitar el detalle").click();
  await expect(consent).not.toBeChecked();
  await expect(button("Probar con la voz")).toHaveCount(0);
  await which.selectOption("2");
  await verifyMap("blue.png");
  await page.setViewportSize({ width: 1024, height: 560 });
  await verifyMap("blue.png");
  await page.setViewportSize({ width: 320, height: 568 });
  await verifyMap("blue.png");
  await choice.press("Enter");
  await consent.check();
  await button("Elegir cuándo cambia cada foto").click();
  await expect(consent).not.toBeChecked();
  await button("Volver al reparto por igual").click();
  await expect(page.locator(".voiceDetail summary")).toHaveText(
    "Acercar un detalle de una foto",
  );
  expect(loads).toEqual([]);
});
test("una foto ilegible no deja un área activa ni se puede aprobar", async ({
  page,
}, info) => {
  const review = await openReview(page, info);
  await page.getByRole("button", { name: "Volver a la selección" }).click();
  await page.getByLabel("Fotografías · JPG").setInputFiles({
    name: "incompleta.png",
    mimeType: "image/png",
    buffer: Buffer.from("sin imagen"),
  });
  await expect(page.getByRole("alert")).toContainText("incompleta.png");
  await expect(review).toBeDisabled();
  await page.getByRole("button", { name: "Quitar incompleta.png" }).click();
  await expect(review).toBeEnabled();
  await expect(page.getByRole("alert")).toHaveCount(0);
});
