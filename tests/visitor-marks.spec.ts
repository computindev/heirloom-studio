import { expect, test, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const viewer = pathToFileURL(resolve("public/ver-en-familia.html")).href;
let dir: string, film: Buffer, edition: Buffer;
test.beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "heirloom-visitor-"));
  const output = join(dir, "sala.mp4");
  execFileSync("ffmpeg", [
    "-hide_banner",
    "-loglevel",
    "error",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=192x108:rate=25",
    "-f",
    "lavfi",
    "-i",
    "anoisesrc=color=pink:amplitude=0.015:seed=12",
    "-t",
    "3",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-pix_fmt",
    "yuv420p",
    "-c:a",
    "aac",
    output,
  ]);
  film = readFileSync(output);
  // Change a harmless encoder metadata byte while retaining size and duration.
  edition = Buffer.from(film);
  const encoder = edition.indexOf("Lavf");
  expect(encoder).toBeGreaterThan(0);
  edition[encoder] = "J".charCodeAt(0);
});
test.afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

async function chooseFilm(
  page: Page,
  buffer = film,
  name = "Nombre privado.mp4",
) {
  await page
    .getByLabel("Elegir película MP4")
    .setInputFiles({ name, mimeType: "video/mp4", buffer });
  await expect(page.locator("#filename")).toHaveText(name);
  await expect(
    page.getByRole("button", { name: "Conservar este momento" }),
  ).toBeEnabled();
}
async function seek(page: Page, seconds: number) {
  await page.locator("video").evaluate(
    (v: HTMLVideoElement, s) =>
      new Promise<void>((done) => {
        v.pause();
        v.addEventListener("seeked", () => done(), { once: true });
        v.currentTime = s;
      }),
    seconds,
  );
}
async function openResponse(page: Page, buffer: Buffer) {
  await page.getByLabel("Abrir respuesta").setInputFiles({
    name: "respuesta.json",
    mimeType: "application/json",
    buffer,
  });
  await expect(page.getByLabel("Abrir respuesta")).toBeEnabled();
}

test("a voluntary response crosses devices offline and seeks the exact renamed edition", async ({
  browser,
}) => {
  const context = await browser.newContext({
    offline: true,
    viewport: { width: 360, height: 740 },
    hasTouch: true,
  });
  const requests: string[] = [];
  context.on("request", (request) => requests.push(request.url()));
  const page = await context.newPage();
  const downloads: string[] = [];
  page.on("download", (d) => downloads.push(d.suggestedFilename()));
  await page.goto(viewer);
  await page.keyboard.press("Tab");
  await expect(page.getByLabel("Elegir película MP4")).toBeFocused();
  await chooseFilm(page);
  await page.locator("video").evaluate((v: HTMLVideoElement) => v.play());
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime),
    )
    .toBeGreaterThan(0.1);
  await expect(
    page.getByRole("button", { name: "Guardar mi respuesta" }),
  ).toBeDisabled();
  await seek(page, 1.234);
  const keep = page.getByRole("button", { name: "Conservar este momento" });
  await keep.focus();
  await page.keyboard.press("Space");
  await expect(
    page.getByRole("button", { name: "Ir a 0:01,2 · Conservar" }),
  ).toBeVisible();
  const position = await page
    .locator("video")
    .evaluate((v: HTMLVideoElement) => v.currentTime);
  await seek(page, 2.5);
  await page.getByRole("button", { name: "Saltaría este momento" }).click();
  await seek(page, 0.4);
  await keep.click();
  await page.getByRole("button", { name: "Quitar 0:00,4 · Conservar" }).click();
  await page.getByLabel("Si has visto varias versiones").selectOption("this");
  expect(downloads).toEqual([]);
  const result = page.waitForEvent("download");
  await page.getByRole("button", { name: "Guardar mi respuesta" }).click();
  const download = await result;
  expect(download.suggestedFilename()).toBe("respuesta-familiar.json");
  const payload = readFileSync((await download.path())!);
  expect(JSON.parse(payload.toString())).toEqual({
    format: "heirloom.screening-response.v1",
    sha256: createHash("sha256").update(film).digest("hex"),
    marks: [
      { seconds: position, choice: "keep" },
      { seconds: 2.5, choice: "skip" },
    ],
    preference: "this",
  });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    360,
  );
  expect(
    await page.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
  expect(await context.cookies()).toEqual([]);
  expect(
    requests.filter(
      (url) => !url.startsWith("file:") && !url.startsWith("blob:"),
    ),
  ).toEqual([]);
  await context.close();

  const owner = await browser.newContext({ offline: true });
  const review = await owner.newPage();
  await review.goto(viewer);
  await chooseFilm(review, film, "Edición recibida.mp4");
  await openResponse(review, payload);
  await expect(review.getByRole("button", { name: /^Ir a/ })).toHaveCount(2);
  await review.getByRole("button", { name: "Ir a 0:01,2 · Conservar" }).click();
  await expect
    .poll(() =>
      review
        .locator("video")
        .evaluate((v: HTMLVideoElement) => [
          v.currentTime,
          v.paused,
          v.seeking,
        ]),
    )
    .toEqual([position, true, false]);
  await expect(review.getByLabel("Si has visto varias versiones")).toHaveValue(
    "this",
  );
  await chooseFilm(review, edition, "Edición recibida.mp4");
  await openResponse(review, payload);
  await expect(
    review.getByText("Esta respuesta pertenece a otra edición.", {
      exact: false,
    }),
  ).toBeVisible();
  await expect(review.getByRole("button", { name: /^Ir a/ })).toHaveCount(0);
  await owner.close();
});

test("invalid imports and declined replacements preserve a voluntary draft", async ({
  page,
}) => {
  await page.goto(viewer);
  await chooseFilm(page);
  await seek(page, 0.8);
  await page.getByRole("button", { name: "Saltaría este momento" }).click();
  const base = {
    format: "heirloom.screening-response.v1",
    sha256: createHash("sha256").update(film).digest("hex"),
    marks: [{ seconds: 1, choice: "keep" }],
    preference: null,
  };
  for (const invalid of [
    { ...base, command: "edit" },
    { ...base, marks: [{ seconds: 50, choice: "skip" }] },
    { ...base, marks: [{ seconds: -1, choice: "keep" }] },
    { ...base, preference: "https://invalid.test/" },
    { ...base, marks: [{ seconds: 1, choice: "keep", note: "<img src=x>" }] },
    { ...base, marks: Array(101).fill(base.marks[0]) },
    { ...base, marks: [base.marks[0], base.marks[0]] },
  ]) {
    await openResponse(page, Buffer.from(JSON.stringify(invalid)));
    await expect(page.locator("#note-status")).toContainText(
      /no contiene|no se pueden/,
    );
  }
  await openResponse(page, Buffer.alloc(32769));
  await expect(page.locator("#note-status")).toHaveText(/tamaño/);
  await openResponse(page, Buffer.from("invalid"));
  await expect(page.locator("#note-status")).toHaveText(/archivo JSON/);
  const mark = page.getByRole("button", { name: "Ir a 0:00,8 · Saltar" });
  await expect(mark).toBeVisible();
  page.once("dialog", (d) => d.dismiss());
  await openResponse(page, Buffer.from(JSON.stringify(base)));
  await expect(mark).toBeVisible();
  page.once("dialog", (d) => d.dismiss());
  await page.getByLabel("Elegir película MP4").setInputFiles({
    name: "distinta.mp4",
    mimeType: "video/mp4",
    buffer: edition,
  });
  await expect(page.getByLabel("Elegir película MP4")).toBeEnabled();
  await expect(page.locator("#filename")).toHaveText("Nombre privado.mp4");
  await expect(mark).toBeVisible();
  await page.getByLabel("Elegir película MP4").setInputFiles({
    name: "vacía.mp4",
    mimeType: "video/mp4",
    buffer: Buffer.alloc(32),
  });
  await expect(page.locator("#film-status")).toContainText("no pudo abrir");
  await expect(mark).toBeVisible();
  page.once("dialog", (d) => d.accept());
  await openResponse(page, Buffer.from(JSON.stringify(base)));
  await expect(
    page.getByRole("button", { name: "Ir a 0:01,0 · Conservar" }),
  ).toBeVisible();
});

test("an unavailable digest leaves playback available and disables unbound responses", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(crypto, "subtle", { value: undefined });
  });
  await page.goto(viewer);
  await page
    .getByLabel("Elegir película MP4")
    .setInputFiles({ name: "prueba.mp4", mimeType: "video/mp4", buffer: film });
  await expect(page.locator("#film-status")).toHaveText(/no pudo comprobar/);
  await expect(page.getByLabel("Abrir respuesta")).toBeDisabled();
  await page.locator("video").evaluate((v: HTMLVideoElement) => v.play());
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime),
    )
    .toBeGreaterThan(0.1);
});

test("a viewer can explicitly withdraw a saved or imported response", async ({
  page,
}) => {
  await page.goto(viewer);
  await chooseFilm(page);
  const pref = page.getByLabel("Si has visto varias versiones");
  const save = page.getByRole("button", { name: "Guardar mi respuesta" });
  const withdrawn = page.getByRole("button", {
    name: "Guardar respuesta retirada",
  });
  const keep = page.getByRole("button", { name: "Conservar este momento" });
  const remove = page.getByRole("button", { name: /^Quitar/ });
  // A never-saved draft can return to simply watching.
  await keep.click();
  await remove.click();
  await expect(save).toBeDisabled();
  await pref.selectOption("other");
  const delivery = page.waitForEvent("download");
  await save.click();
  const previous = readFileSync((await (await delivery).path())!);
  expect(JSON.parse(previous.toString()).marks).toEqual([]);
  expect(JSON.parse(previous.toString()).preference).toBe("other");
  await pref.selectOption("");
  await expect(withdrawn).toBeEnabled();
  await expect(page.locator("#withdrawal")).toBeVisible();
  page.once("dialog", (d) => d.dismiss());
  await openResponse(page, previous);
  await expect(withdrawn).toBeEnabled();
  page.once("dialog", (d) => d.accept());
  await openResponse(page, previous);
  await expect(pref).toHaveValue("other");
  await keep.click();
  await pref.selectOption("");
  await remove.click();
  page.once("dialog", (d) => d.dismiss());
  await page
    .getByLabel("Elegir película MP4")
    .setInputFiles({
      name: "otra.mp4",
      mimeType: "video/mp4",
      buffer: edition,
    });
  await expect(page.getByLabel("Elegir película MP4")).toBeEnabled();
  await expect(page.locator("#filename")).toHaveText("Nombre privado.mp4");
  await expect(withdrawn).toBeEnabled();
  const revised = page.waitForEvent("download");
  await withdrawn.click();
  const payload = readFileSync((await (await revised).path())!);
  expect(JSON.parse(payload.toString())).toEqual({
    ...JSON.parse(previous.toString()),
    marks: [],
    preference: null,
  });
  await expect(page.locator("#withdrawal")).toBeHidden();
  // A fresh recipient can read both messages. The new file retires the earlier choices.
  await page.reload();
  await chooseFilm(page);
  await openResponse(page, previous);
  await expect(pref).toHaveValue("other");
  await openResponse(page, payload);
  await expect(page.locator("#note-status")).toHaveText(/Respuesta retirada/);
  await expect(pref).toHaveValue("");
  await expect(page.getByRole("button", { name: /^Ir a/ })).toHaveCount(0);
  await expect(page.locator("#withdrawal")).toBeHidden();
});

test("landscape shows the film and both marking controls together; adjacent marks have distinct times", async ({
  page,
}) => {
  await page.setViewportSize({ width: 667, height: 375 });
  await page.goto(viewer);
  await chooseFilm(page);
  const keep = page.getByRole("button", { name: "Conservar este momento" });
  const skip = page.getByRole("button", { name: "Saltaría este momento" });
  await expect(page.locator("video")).toBeInViewport({ ratio: 1 });
  await expect(keep).toBeInViewport({ ratio: 1 });
  await expect(skip).toBeInViewport({ ratio: 1 });
  await seek(page, 1.01);
  await keep.click();
  await seek(page, 1.09);
  await skip.click();
  await expect(
    page.getByRole("button", { name: "Ir a 1,01 s · Conservar" }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Ir a 1,09 s · Saltar" }),
  ).toBeVisible();
  expect(
    await page.evaluate(() => [
      window.scrollY,
      document.documentElement.scrollWidth,
    ]),
  ).toEqual([0, 667]);
});

test("a film above the memory limit stays watchable without trying to buffer it", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(File.prototype, "size", {
      get: () => 256 * 1024 * 1024 + 1,
    });
    File.prototype.arrayBuffer = () => {
      throw Error("Unexpected full buffer");
    };
  });
  await page.goto(viewer);
  await page
    .getByLabel("Elegir película MP4")
    .setInputFiles({ name: "larga.mp4", mimeType: "video/mp4", buffer: film });
  await expect(page.locator("#film-status")).toHaveText(/hasta 256 MiB/);
  await expect(
    page.getByRole("button", { name: "Conservar este momento" }),
  ).toBeDisabled();
  await page.locator("video").evaluate((v: HTMLVideoElement) => v.play());
  await expect
    .poll(() =>
      page.locator("video").evaluate((v: HTMLVideoElement) => v.currentTime),
    )
    .toBeGreaterThan(0.1);
});
