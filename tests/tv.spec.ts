import { expect, test, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";

const manager = "http://127.0.0.1:3240";
const receiver = "http://localhost:3241";
let host: ChildProcess;
test.beforeAll(async () => {
  host = spawn(process.execPath, ["--import", "tsx", "tests/tv.fixture.ts"], {
    env: { ...process.env, TV_OWNER_PORT: "3240", TV_PORT: "3241" },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    host.stdout!.on("data", (buf) => {
      if (buf.toString().includes("Ready")) resolve();
    });
    host.once("error", reject);
    host.once("exit", () => reject(Error("Test fixture stopped")));
  });
});
test.afterAll(async () => {
  if (host.exitCode === null && host.kill("SIGTERM")) await once(host, "exit");
});

async function capture(page: Page, name: string) {
  if (!process.env.TV_PROOF_DIR) return;
  await page.evaluate(() => document.fonts.ready.then(() => true));
  await page.screenshot({
    path: join(process.env.TV_PROOF_DIR, name + ".png"),
    fullPage: true,
  });
}
const button = (page: Page, name: string) =>
  page.getByRole("button", { name, exact: true });
const state = (page: Page) =>
  page.locator("video").evaluate((v: HTMLVideoElement) => ({
    time: v.currentTime,
    paused: v.paused,
    frames: v.getVideoPlaybackQuality().totalVideoFrames,
  }));

test("approve once, play, resume, interrupt, add a historical cut, withdraw, revoke and leave as guest", async ({
  browser,
  request,
}) => {
  const owner = await browser.newPage({
    viewport: { width: 1280, height: 900 },
  });
  const tv = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
  const guest = await browser.newPage();
  const phone = await browser.newPage({
    viewport: { width: 390, height: 844 },
  });
  const errors: string[] = [];
  for (const page of [owner, tv, guest, phone])
    page.on("pageerror", (e) => errors.push(e.message));
  await owner.goto(manager);
  const challenge = tv.waitForResponse(
    (r) => r.url() === receiver + "/watch/remote",
  );
  await tv.goto(receiver);
  const { nonce, code } = await (await challenge).json();
  await expect(tv.locator("aside svg")).toBeVisible();
  await capture(tv, "01-pair");
  await phone.goto(receiver + "/#enlace=" + nonce);
  await expect(phone.getByText("Solicitud enviada")).toBeVisible();
  await capture(phone, "02-request");
  await owner.getByText(/Solicitud por QR/).click();
  await expect(owner.getByLabel("Código de la TV")).toHaveValue(code);
  await owner.getByLabel("Nombre de la pantalla").fill("Sala de los abuelos");
  await button(owner, "Autorizar pantalla").click();
  await expect(tv.getByText(/Todo listo/)).toBeVisible();
  await expect(tv.locator("img")).toHaveCount(0);
  await owner
    .getByLabel("Exportación de Studio")
    .selectOption({ label: "Copia modificada · v3 · 0:15" });
  await button(owner, "Compartir con Sala de los abuelos").click();
  await expect(owner.getByRole("alert")).toBeVisible();
  await expect(tv.getByText(/Todo listo/)).toBeVisible();
  await owner
    .getByLabel("Exportación de Studio")
    .selectOption({ label: "Al caer la tarde · v3 · 0:15" });
  await owner.getByLabel(/Incluir los subtítulos/).check();
  await owner.getByText("Portada y capítulos").click();
  await owner.getByLabel("Capítulo 2").fill("El atardecer");
  await expect(owner.locator(".chapter img")).toHaveCount(3);
  await capture(owner, "03-share");
  await button(owner, "Compartir con Sala de los abuelos").click();
  await expect(button(tv, "Ver juntos")).toBeFocused();
  await expect(tv.locator("video")).toHaveCount(0);
  await expect
    .poll(() =>
      tv
        .locator("img")
        .evaluateAll((images) =>
          images.every(
            (i) => i instanceof HTMLImageElement && i.naturalWidth > 0,
          ),
        ),
    )
    .toBe(true);
  await capture(tv, "04-home");
  const cover = await tv.locator(".poster").getAttribute("src");
  const prefix = receiver + cover!.slice(0, cover!.lastIndexOf("/"));
  const mp4 = prefix + "/film.mp4";
  const bytes = await tv.request.get(mp4, { headers: { Range: "bytes=0-15" } });
  expect(bytes.status()).toBe(206);
  expect((await bytes.body()).length).toBe(16);
  expect(bytes.headers()["cache-control"]).toContain("no-store");
  expect((await tv.request.head(mp4)).status()).toBe(200);
  expect(
    (await tv.request.get(mp4, { headers: { Range: "bytes=99-8" } })).status(),
  ).toBe(416);
  expect((await request.get(mp4)).status()).toBe(404);
  expect((await phone.request.get(prefix + "/es.vtt")).status()).toBe(404);
  expect(
    (
      await tv.request.post(receiver + "/manage", { data: { action: "list" } })
    ).status(),
  ).toBe(404);
  expect((await tv.request.get(receiver + "/api/media")).status()).toBe(404);
  if (process.env.TV_BENCHMARK === "1") {
    const samples: number[] = [];
    for (let i = 0; i < 20; i++) {
      const before = Date.now();
      await tv.keyboard.press("Enter");
      await expect
        .poll(async () => (await state(tv)).frames)
        .toBeGreaterThan(0);
      samples.push(Date.now() - before);
      await tv.keyboard.press("Escape");
      await expect(tv.locator("video")).toHaveCount(0);
    }
    console.log({ playbackSamplesMs: samples });
  }
  await tv.keyboard.press("ArrowDown");
  await tv.keyboard.press("ArrowRight");
  await expect(tv.getByRole("button", { name: /El atardecer/ })).toBeFocused();
  const started = Date.now();
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  const startupMs = Date.now() - started;
  await tv.keyboard.press("ArrowUp");
  await expect
    .poll(() =>
      tv
        .locator("video")
        .evaluate((v: HTMLVideoElement) => v.textTracks[0].activeCues?.length),
    )
    .toBe(1);
  await tv.keyboard.press("Enter");
  const paused = await state(tv);
  expect(paused.paused).toBe(true);
  expect(paused.time).toBeGreaterThanOrEqual(5);
  await expect(tv.locator(".subtitles")).toHaveText("Volvemos al atardecer.");
  const box = await tv.locator(".subtitles").boundingBox();
  expect(box!.y + box!.height).toBeLessThan(
    (await tv.locator(".transport").boundingBox())!.y,
  );
  await capture(tv, "05-captions");
  await tv.reload();
  await expect(button(tv, "Continuar")).toBeFocused();
  await capture(tv, "06-resume");
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).paused).toBe(false);
  const difference = Math.abs((await state(tv)).time - paused.time);
  console.log({
    startupMs,
    pausedAt: paused.time,
    resumeErrorSeconds: difference,
  });
  expect(difference).toBeLessThan(1);
  await tv.keyboard.press("Escape");
  await expect(button(tv, "Continuar")).toBeFocused();
  await tv.keyboard.press("ArrowRight");
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  expect((await state(tv)).time).toBeLessThan(2);

  await tv.context().setOffline(true);
  await expect(tv.getByText("Sin conexión")).toBeVisible();
  await expect(tv.locator("video,img")).toHaveCount(0);
  await expect(tv.locator("body")).not.toContainText("Al caer la tarde");
  await capture(tv, "07-offline");
  await tv.context().setOffline(false);
  await expect(
    tv.getByRole("heading", { name: "Al caer la tarde" }),
  ).toBeVisible();
  await expect(tv.locator("video")).toHaveCount(0);
  await guest.goto(receiver);
  const guestCode = (await guest.locator(".code").innerText()).replaceAll(
    " ",
    "",
  );
  await button(owner, "Vincular TV").click();
  await owner.getByLabel("Código de la TV").fill(guestCode);
  await owner.getByLabel("Nombre de la pantalla").fill("Invitados");
  await owner.getByLabel("Sesión de invitados").check();
  await button(owner, "Autorizar pantalla").click();
  await expect(guest.getByText(/Todo listo/)).toBeVisible();
  for (const file of [mp4, prefix + "/es.vtt", prefix + "/0.jpg"])
    expect((await guest.request.get(file)).status()).toBe(404);
  await owner
    .getByLabel("Exportación de Studio")
    .selectOption({ label: "Paseo al río · v3 · 0:15" });
  await button(owner, "Compartir con Invitados").click();
  await expect(button(guest, "Ver juntos")).toBeFocused();
  await expect(guest.locator("body")).not.toContainText("Borrador privado");
  await guest.keyboard.press("Enter");
  await expect.poll(async () => (await state(guest)).time).toBeGreaterThan(0.2);
  await guest.keyboard.press("ArrowRight");
  await expect(button(guest, "Volver a ver")).toBeFocused({ timeout: 12000 });
  await capture(guest, "08-finished");
  await guest.keyboard.press("Enter");
  await expect.poll(async () => (await state(guest)).time).toBeGreaterThan(0.2);
  expect((await state(guest)).time).toBeLessThan(2);
  await guest.keyboard.press("Escape");
  await button(guest, "Salir").click();
  await expect(guest.locator(".code")).toBeVisible();
  await expect(button(owner, "Invitados")).toHaveCount(0);

  await button(owner, "Sala de los abuelos").click();
  await owner
    .getByLabel("Exportación de Studio")
    .selectOption({ label: "Paseo al río · v3 · 0:15" });
  await button(owner, "Compartir con Sala de los abuelos").click();
  await expect(button(tv, "Películas (2)")).toBeVisible();
  await tv.keyboard.press("ArrowUp");
  await tv.keyboard.press("Enter");
  await expect(
    tv.getByRole("heading", { name: "Películas en casa" }),
  ).toBeVisible();
  await capture(tv, "09-collection");
  await tv.keyboard.press("ArrowUp");
  await tv.keyboard.press("Enter");
  await expect(tv.getByRole("heading", { name: "Paseo al río" })).toBeVisible();
  await expect(button(tv, "Ver juntos")).toBeFocused();
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.2);
  const withdrawal = Date.now();
  await owner
    .locator(".grant")
    .filter({ hasText: "Paseo al río" })
    .getByRole("button")
    .click();
  await expect(tv.locator("video")).toHaveCount(0);
  await expect(
    tv.getByRole("heading", { name: "Al caer la tarde" }),
  ).toBeVisible();
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.2);
  console.log({ withdrawAndPlayOtherMs: Date.now() - withdrawal });
  const revoke = Date.now();
  await button(owner, "Desvincular pantalla").click();
  await button(owner, "Confirmar desvinculación").click();
  await expect(tv.locator(".code")).toBeVisible();
  await expect(tv.locator("video,img")).toHaveCount(0);
  expect((await tv.request.get(mp4)).status()).toBe(404);
  console.log({ revokeMs: Date.now() - revoke });
  expect(errors).toEqual([]);
  for (const page of [tv, guest, phone, owner]) await page.close();
});
