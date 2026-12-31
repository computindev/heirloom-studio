import { expect, test, type Page } from "@playwright/test";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { join } from "node:path";

import type { Dashboard } from "../src/tv/contract";
import { activeManager, ownerAddress, port } from "../src/tv/ports";

const ownerPort = process.env.TV_TEST_OWNER_PORT ?? "3240";
const receiverPort = port(process.env.TV_TEST_PORT, 3241);
const manager = ownerAddress(ownerPort);
const receiver = "http://localhost:" + receiverPort;
let host: ChildProcess;
test.beforeAll(async () => {
  host = spawn(process.execPath, ["--import", "tsx", "tests/tv.fixture.ts"], {
    env: {
      ...process.env,
      TV_OWNER_PORT: ownerPort,
      TV_PORT: String(receiverPort),
    },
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

function gate() {
  let release!: () => void;
  const wait = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { wait, release };
}

async function dashboard(page: Page): Promise<Dashboard> {
  const response = await page.request.post(manager + "/manage", {
    headers: { Origin: manager },
    data: { action: "list" },
  });
  expect(response.ok()).toBe(true);
  return response.json();
}

async function screening(tv: Page, name: string, guest = false) {
  const owner = await tv.context().newPage();
  const { candidates } = await dashboard(owner);
  const film = candidates.find((item) => item.title === "Al caer la tarde")!;
  await owner.goto(manager + "/#" + film.project + "/" + film.revision);
  await expect(owner.getByText(/Desde Studio/)).toContainText(film.title);
  await tv.goto(receiver);
  const code = (await tv.locator(".code").innerText()).replaceAll(" ", "");
  await button(owner, "Vincular TV").click();
  await owner.getByLabel("Código de la TV").fill(code);
  await owner.getByLabel("Nombre de la pantalla").fill(name);
  if (guest) await owner.getByLabel("Sesión de invitados").check();
  await button(owner, "Autorizar pantalla").click();
  await expect(owner.getByLabel("Título en la TV")).toHaveValue(film.title);
  await owner.getByLabel(/Incluir los subtítulos/).check();
  await button(owner, "Compartir con " + name).click();
  await expect(button(tv, "Ver juntos")).toBeFocused();
  return owner;
}

test("withdraw and revoke remain available during a delayed publication", async ({
  page: tv,
}) => {
  expect(await activeManager(ownerPort)).toBe(manager);
  const owner = await screening(tv, "Sala A");
  let delay = gate();
  await owner.route("**/manage", async (route) => {
    if (route.request().postDataJSON().action === "publish") await delay.wait;
    await route.continue();
  });
  const publish = async (label: string) => {
    await owner.getByLabel("Exportación de Studio").selectOption({ label });
    const started = owner.waitForRequest(
      (req) =>
        req.url().endsWith("/manage") &&
        req.postDataJSON().action === "publish",
    );
    await button(owner, "Compartir con Sala A").click();
    await started;
    await expect(button(owner, "Compartir con Sala A")).toBeDisabled();
    await expect(button(owner, "Retirar")).toBeEnabled();
    await expect(button(owner, "Desvincular pantalla")).toBeEnabled();
  };
  await publish("Paseo al río · v3 · 0:15");
  await button(owner, "Retirar").click();
  await expect(tv.getByText(/Todo listo/)).toBeVisible();
  delay.release();
  await expect(tv.getByRole("heading", { name: "Paseo al río" })).toBeVisible();
  await expect(owner.locator(".grant")).toHaveCount(1);
  await expect(owner.locator(".grant")).toContainText("Paseo al río");
  delay = gate();
  await publish("Solo en Studio · v3 · 0:15");
  await button(owner, "Desvincular pantalla").click();
  await button(owner, "Confirmar desvinculación").click();
  await expect(tv.locator(".code")).toBeVisible();
  const rejected = owner.waitForResponse(
    (res) =>
      res.url().endsWith("/manage") &&
      res.request().postDataJSON().action === "publish",
  );
  delay.release();
  expect((await rejected).status()).toBe(404);
  expect(
    (await dashboard(owner)).screens.some((s) => s.name === "Sala A"),
  ).toBe(false);
  await expect(tv.locator("video,img")).toHaveCount(0);
});

const select = (page: Page) =>
  page.evaluate(() =>
    document.activeElement!.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Select",
        bubbles: true,
        cancelable: true,
      }),
    ),
  );

test("Tab reveals controls, focus stays visible and Select activates the focused control", async ({
  page: tv,
}) => {
  await screening(tv, "Sala B");
  await tv.keyboard.press("Enter");
  await expect(tv.locator("video")).toBeVisible();
  await expect(tv.locator(".overlay")).toHaveCount(0);
  await tv.keyboard.press("Tab");
  await expect(button(tv, "Volver")).toBeFocused();
  const start = (await state(tv)).time;
  await expect
    .poll(async () => (await state(tv)).time)
    .toBeGreaterThan(start + 3.2);
  await expect(button(tv, "Volver")).toBeFocused();
  await tv.keyboard.press("Tab");
  await expect(button(tv, "Retroceder 10 segundos")).toBeFocused();
  await tv.keyboard.press("Tab");
  await expect(button(tv, "OK · Pausa")).toBeFocused();
  await select(tv);
  await expect(button(tv, "OK · Continuar")).toBeFocused();
  await tv.keyboard.press("Space");
  await expect(button(tv, "OK · Pausa")).toBeFocused();
  await tv.keyboard.press("Enter");
  await expect(button(tv, "OK · Continuar")).toBeFocused();
  await tv.keyboard.press("Shift+Tab");
  await select(tv);
  await expect.poll(async () => (await state(tv)).time).toBeLessThan(2);
  await tv.goBack();
  await expect(tv.locator("video")).toHaveCount(0);
  await select(tv);
  await expect(tv.locator("video")).toBeVisible();
  await expect(tv.locator(".overlay")).toHaveCount(0);
  await tv.keyboard.press("Shift+Tab");
  await expect(tv.locator("[aria-pressed]")).toBeFocused();
  await select(tv);
  await expect(tv.locator("[aria-pressed]")).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await tv.keyboard.press("ArrowDown");
  await expect(button(tv, "Continuar")).toBeFocused();
  await tv.keyboard.press("Escape");
  const resume = button(tv, "Volver a Heirloom");
  await expect(resume).toBeFocused();
  await tv.context().setOffline(true);
  await tv.context().setOffline(false);
  await tv.evaluate(() => {
    for (const hidden of [true, false]) {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    Reflect.deleteProperty(document, "hidden");
  });
  await expect(resume).toBeFocused();
  await expect(tv.locator("video,img")).toHaveCount(0);
  await tv.reload();
  await expect(resume).toBeFocused();
  await select(tv);
  await expect(button(tv, "Continuar")).toBeFocused();
});

test("exiting a guest blanks immediately and recovers from a lost unlink acknowledgement", async ({
  page: tv,
}) => {
  await screening(tv, "Sala C", true);
  const delay = gate();
  let failed = false;
  await tv.route("**/watch/remote", async (route) => {
    if (!failed && route.request().postDataJSON().action === "forget") {
      failed = true;
      await delay.wait;
      await route.fetch();
      await route.abort();
    } else await route.continue();
  });
  await button(tv, "Salir").click();
  await expect(tv.getByText("Desvinculando…")).toBeVisible();
  await expect(tv.locator("img,video")).toHaveCount(0);
  await expect(tv.locator("body")).not.toContainText("Al caer la tarde");
  delay.release();
  await expect(tv.getByRole("alert")).toContainText("confirmar");
  await expect(button(tv, "Reintentar")).toBeFocused();
  await tv.keyboard.press("Enter");
  await expect(tv.locator(".code")).toBeVisible();
});

test("retry a failed final checkpoint after Back, ignoring a delayed pre-seek position", async ({
  page: tv,
}) => {
  const owner = await screening(tv, "Sala D");
  const delay = gate();
  let stalled = false,
    failed = false,
    writes = 0;
  const received = gate();
  await tv.route("**/watch/remote", async (route) => {
    const { action, position } = route.request().postDataJSON();
    if (action === "progress") {
      writes++;
      if (position >= 300 && !stalled) {
        stalled = true;
        await delay.wait;
      } else if (stalled && position < 300) {
        if (!failed) {
          failed = true;
          return route.abort();
        }
        received.release();
      }
    }
    await route.continue();
  });
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.3);
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).paused).toBe(true);
  const before = (await state(tv)).time;
  await tv.keyboard.press("ArrowRight");
  await expect.poll(() => stalled).toBe(true);
  await tv.keyboard.press("ArrowLeft");
  await expect.poll(async () => (await state(tv)).time).toBeCloseTo(before, 1);
  await tv.keyboard.press("Escape");
  await expect(button(tv, "Continuar")).toBeFocused();
  await received.wait;
  const position = async () =>
    (await dashboard(owner)).screens.find((s) => s.name === "Sala D")!.grants[0]
      .film.position;
  await expect.poll(position).toBe(Math.round(before * 30));
  const late = tv.waitForResponse(
    (res) =>
      res.url().endsWith("/watch/remote") &&
      res.request().postDataJSON().position >= 300,
  );
  delay.release();
  expect((await late).ok()).toBe(true);
  expect(await position()).toBe(Math.round(before * 30));
  expect(writes).toBeLessThan(10);
  await tv.reload();
  await expect(button(tv, "Continuar")).toBeFocused();
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).paused).toBe(false);
  expect(Math.abs((await state(tv)).time - before)).toBeLessThan(1);
});
