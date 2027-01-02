import { expect, test, type Page } from "@playwright/test";
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import { createHash } from "node:crypto";
import { join } from "node:path";

import type { Dashboard } from "../src/tv/contract";
import { ownerAddress, port } from "../src/tv/ports";

const ownerPort = process.env.TV_TEST_OWNER_PORT ?? "3240";
const receiverPort = port(process.env.TV_TEST_PORT, 3241);
const manager = ownerAddress(ownerPort);
const receiver = "http://localhost:" + receiverPort;
let host: ChildProcess;
let fixtureLibrary: string;
test.beforeAll(async () => {
  host = spawn(process.execPath, ["--import", "tsx", "tests/tv.fixture.ts"], {
    env: {
      ...process.env,
      TV_OWNER_PORT: ownerPort,
      TV_PORT: String(receiverPort),
    },
    stdio: ["ignore", "pipe", "inherit", "ipc"],
  });
  const library = once(host, "message");
  await new Promise<void>((resolve, reject) => {
    host.stdout!.on("data", (buf) => {
      if (buf.toString().includes("Ready")) resolve();
    });
    host.once("error", reject);
    host.once("exit", () => reject(Error("Test fixture stopped")));
  });
  [fixtureLibrary] = await library;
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
  await owner.getByLabel("Incluir capítulos").check();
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
  expect((await phone.request.get(prefix + "/captions.vtt")).status()).toBe(
    404,
  );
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
  await expect(tv.locator("video track")).toHaveAttribute("srclang", "es");
  await expect(tv.locator("video track")).toHaveAttribute("label", "Español");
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
  // The receiver doesn't poll while a single-screen HDMI user is in the manager.
  await guest.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await button(owner, "Autorizar pantalla").click();
  await expect(owner.getByText(/Vuelve a la pestaña/)).toBeVisible();
  for (const file of [mp4, prefix + "/captions.vtt", prefix + "/0.jpg"])
    expect((await guest.request.get(file)).status()).toBe(404);
  await owner
    .getByLabel("Exportación de Studio")
    .selectOption({ label: "Paseo al río · v3 · 0:15" });
  await button(owner, "Compartir con Invitados").click();
  await expect(owner.locator(".grant")).toHaveCount(1);
  const pendingGuest = (await dashboard(owner)).screens.find(
    (s) => s.name === "Invitados",
  )!;
  expect(pendingGuest.awaitingGuest).toBe(true);
  const path =
    receiver + "/watch/" + pendingGuest.grants[0].film.id + "/film.mp4";
  expect((await guest.request.head(path)).status()).toBe(404);
  await guest.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(
    owner.getByText(/Deja la ventana de la TV visible/),
  ).toBeVisible();
  expect((await guest.request.head(path)).status()).toBe(200);
  const historical = await guest.request.get(path);
  expect(historical.status()).toBe(200);
  const delivered = await historical.body();
  expect(delivered.includes(Buffer.from("Private fixture"))).toBe(false);
  expect(createHash("sha256").update(delivered).digest("hex")).not.toBe(
    pendingGuest.grants[0].sha256,
  );
  const tail = await guest.request.get(path, {
    headers: { Range: "bytes=-32" },
  });
  expect(tail.status()).toBe(206);
  expect(await tail.body()).toEqual(delivered.subarray(-32));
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
  await owner.getByLabel(/Incluir los subtítulos/).check();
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
  // This TV already has captions enabled. Follow the selected release,
  // even if the owner has since opened a draft in a different language.
  await expect(tv.locator("video track")).toHaveAttribute("srclang", "en");
  await expect(tv.locator("video track")).toHaveAttribute("label", "English");
  const withdrawal = Date.now();
  await owner
    .locator(".grant")
    .filter({ hasText: "Paseo al río" })
    .getByRole("button", { name: "Retirar", exact: true })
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

async function screening(tv: Page, name: string, guest = false, light = false) {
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
  const quality = owner.getByLabel("Copia para la TV");
  await expect(quality).toHaveValue("original");
  if (light) await quality.selectOption("light");
  else await owner.getByLabel(/Incluir los subtítulos/).check();
  await button(owner, "Compartir con " + name).click();
  await expect(button(tv, "Ver juntos")).toBeFocused();
  return owner;
}

test("an opt-in light copy is private to its screen and withdraws independently of the original", async ({
  browser,
  page: tv,
}) => {
  const owner = await screening(tv, "Copia original");
  const lightContext = await browser.newContext();
  const lightTV = await lightContext.newPage();
  const lightOwner = await screening(lightTV, "Copia ligera", false, true);
  const { screens } = await dashboard(lightOwner);
  const [original] = screens.find((s) => s.name === "Copia original")!.grants;
  const [light] = screens.find((s) => s.name === "Copia ligera")!.grants;
  expect(light.sha256).toBe(original.sha256);
  expect(light.artifactId).toBe(original.artifactId);
  expect(light.film.chapters).toEqual([]);
  expect(light.film.subtitles).toBe(false);
  expect(light.film).not.toHaveProperty("captionLanguage");
  const originalPath = receiver + `/watch/${original.film.id}/film.mp4`;
  const lightPath = receiver + `/watch/${light.film.id}/`;
  const hash = (body: Buffer) =>
    createHash("sha256").update(body).digest("hex");
  expect(hash(await (await tv.request.get(originalPath)).body())).toBe(
    original.sha256,
  );
  expect(
    hash(await (await lightTV.request.get(lightPath + "film.mp4")).body()),
  ).toBe(light.rendition!.sha256);
  expect(light.rendition!.sha256).not.toBe(original.sha256);
  expect((await tv.request.head(lightPath + "film.mp4")).status()).toBe(404);
  expect((await lightTV.request.head(originalPath)).status()).toBe(404);
  for (const name of ["captions.vtt", "0.jpg", "2.jpg", "source.mp4"])
    expect((await lightTV.request.head(lightPath + name)).status()).toBe(404);

  await lightTV.keyboard.press("Enter");
  await expect
    .poll(async () => (await state(lightTV)).frames)
    .toBeGreaterThan(0);
  expect(
    await lightTV
      .locator("video")
      .evaluate((v: HTMLVideoElement) => [
        v.videoWidth,
        v.videoHeight,
        v.duration,
      ]),
  ).toEqual([480, 270, 15]);
  await expect(lightOwner.locator(".grant")).toContainText("Copia ligera");
  await button(lightOwner, "Retirar").click();
  await expect(lightTV.getByText(/Todo listo/)).toBeVisible();
  expect((await lightTV.request.head(lightPath + "film.mp4")).status()).toBe(
    404,
  );
  expect((await tv.request.head(originalPath)).status()).toBe(200);
  await lightContext.close();
  await owner.close();
});

test("withdraw and revoke remain available during a delayed publication", async ({
  page: tv,
}) => {
  const owner = await screening(tv, "Sala A");
  await owner.setViewportSize({ width: 375, height: 740 });
  let delay = gate();
  const screen = (await dashboard(owner)).screens.find(
    (s) => s.name === "Sala A",
  )!;
  let encoding = false;
  await owner.route("**/manage", async (route) => {
    const action = route.request().postDataJSON().action;
    if (action === "list" && encoding) {
      const response = await route.fetch();
      return route.fulfill({
        response,
        json: {
          ...(await response.json()),
          preparing: {
            screen: screen.id,
            quality: "light",
            done: 112,
            frames: 450,
          },
        },
      });
    }
    if (action === "publish") await delay.wait;
    await route.continue();
  });
  const publish = async (label: string) => {
    await owner.getByLabel("Exportación de Studio").selectOption({ label });
    await owner.getByLabel("Copia para la TV").selectOption("light");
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
  encoding = true;
  const progress = owner.getByRole("progressbar", {
    name: "Copia ligera para Sala A",
  });
  await expect(progress).toHaveAttribute("value", "112", { timeout: 8000 });
  await expect(progress).toHaveAttribute("max", "450");
  await expect(progress).toBeInViewport();
  await expect(owner.getByText(/24 %/)).toBeVisible();
  await expect(button(owner, "Desvincular pantalla")).toBeEnabled();
  await button(owner, "Retirar").click();
  encoding = false;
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
  await expect(owner.getByRole("alert")).toContainText("Sala A");
  await button(owner, "Vincular TV").click();
  await expect(owner.getByRole("alert")).toContainText("Sala A");
  await button(owner, "Cerrar aviso").click();
  await expect(owner.getByRole("alert")).toHaveCount(0);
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

test("Select and Enter reconnect from the offline screen without starting playback", async ({
  page: tv,
}) => {
  await screening(tv, "Sala sin conexión");
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);

  let offline = true;
  let reconnect = gate();
  await tv.route("**/watch/remote", async (route) => {
    if (route.request().postDataJSON().action === "session") {
      if (offline) return route.abort();
      await reconnect.wait;
    }
    await route.continue();
  });

  for (const key of ["Select", "Enter"]) {
    await test.step(`Retry with ${key}`, async () => {
      reconnect = gate();
      offline = true;
      await expect(
        tv.getByRole("heading", { name: "Sin conexión" }),
      ).toBeVisible();
      await expect(
        tv.getByText(/equipo donde vinculaste esta pantalla/),
      ).toBeVisible();
      await expect(tv.locator("video,img")).toHaveCount(0);
      await expect(button(tv, "Reintentar")).toBeFocused();
      offline = false;
      try {
        if (key === "Select") await select(tv);
        else await tv.keyboard.press(key);
        await expect(tv.getByText("Conectando…", { exact: true })).toBeVisible({
          timeout: 3000,
        });
      } finally {
        reconnect.release();
      }
      await expect(
        tv.getByRole("heading", { name: "Al caer la tarde" }),
      ).toBeVisible();
      await expect(
        tv.getByRole("button", { name: /^(Ver juntos|Continuar)$/ }),
      ).toBeFocused();
      await expect(tv.locator("video")).toHaveCount(0);
    });
  }
});

test("leave the opening clear and reserve space for subtitles over each title card", async ({
  page: tv,
}) => {
  await screening(tv, "La primera sonrisa");
  // The private track can be provided with a restored edition. It carries
  // no information about the position of the words baked into the video.
  await tv.route("**/captions.vtt", (r) =>
    r.fulfill({
      contentType: "text/vtt",
      body: "WEBVTT\n\n00:00:00.000 --> 00:00:04.333\n[Piano y viento]\n\n00:00:05.000 --> 00:00:08.000\nYa vuelven.\n\n00:00:13.000 --> 00:00:14.900\n[Risas]\n",
    }),
  );
  await tv.keyboard.press("Enter");
  const video = tv.locator("video");
  const cue = tv.locator(".subtitles");
  const controls = tv.locator(".overlay");
  await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.1);
  expect(await controls.count()).toBe(0);
  await tv.keyboard.press("ArrowUp");
  await expect(cue).toHaveText("[Piano y viento]");
  expect(await controls.count()).toBe(0);
  const top = async () =>
    await cue.evaluate((el) => el.getBoundingClientRect().bottom / innerHeight);
  expect(await top()).toBeLessThan(0.35);
  await tv.keyboard.press("Enter");
  await expect(controls).toBeVisible();
  await expect(button(tv, "OK · Continuar")).toBeVisible();
  expect(await top()).toBeLessThan(0.35);
  const seek = async (t: number) =>
    video.evaluate((v: HTMLVideoElement, t) => {
      v.currentTime = t;
    }, t);
  await seek(4.1);
  await expect(cue).toHaveText("[Piano y viento]");
  expect(await top()).toBeLessThan(0.35);
  await seek(5.5);
  await expect(cue).toHaveText("Ya vuelven.");
  expect(await top()).toBeGreaterThan(0.55);
  await seek(13.5);
  await expect(cue).toHaveText("[Risas]");
  expect(await top()).toBeLessThan(0.35);
  await tv.keyboard.press("Escape");
  await expect(video).toHaveCount(0);
});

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
  // This second play starts at zero after the ten-second rewind.
  // A mounted player and captions alone don't establish a resume position.
  await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.2);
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

test("Back focuses the new position before the next session response, including zero", async ({
  page: tv,
}) => {
  await screening(tv, "Vuelta rápida");
  const delay = gate();
  await tv.route("**/watch/remote", async (route) => {
    if (route.request().postDataJSON()?.action === "session") await delay.wait;
    await route.continue();
  });
  try {
    await tv.keyboard.press("Enter");
    const player = tv.locator("video");
    await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.05);
    await player.evaluate((v: HTMLVideoElement) => {
      v.pause();
      // Exit in the same event turn, before 'seeked', 'pause' and 'timeupdate'.
      v.currentTime = 4;
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown" }));
    });
    await expect(button(tv, "Continuar")).toBeFocused({ timeout: 1800 });
    await select(tv);
    await expect
      .poll(async () => (await state(tv)).time)
      .toBeGreaterThanOrEqual(4);
    await player.evaluate((v: HTMLVideoElement) => {
      v.pause();
      v.currentTime = 0;
      window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
    });
    await expect(button(tv, "Ver juntos")).toBeFocused({ timeout: 1800 });
    await expect(button(tv, "Continuar")).toHaveCount(0);
  } finally {
    delay.release();
  }
});

test("a deliberate rewind before video metadata reaches Home, but Back alone preserves the prior position", async ({
  page: tv,
}) => {
  await screening(tv, "Rebobinar durante la espera");
  await select(tv);
  await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.1);
  const player = tv.locator("video");
  await player.evaluate((v: HTMLVideoElement) => {
    v.pause();
    v.currentTime = 4;
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
  });
  await expect(button(tv, "Continuar")).toBeFocused();
  const hold = gate();
  await tv.route("**/film.mp4", async (route) => {
    await hold.wait;
    await route.abort();
  });
  try {
    for (const rewind of [false, true]) {
      await select(tv);
      await expect.poll(async () => (await state(tv)).time).toBe(4);
      await expect(player).toHaveJSProperty("readyState", 0);
      if (rewind) {
        await tv.keyboard.press("ArrowLeft");
        await expect.poll(async () => (await state(tv)).time).toBe(0);
      }
      await tv.keyboard.press("Escape");
      await expect(button(tv, rewind ? "Ver juntos" : "Continuar")).toBeFocused(
        { timeout: 1800 },
      );
    }
  } finally {
    hold.release();
  }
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

test("share one restored cut, opt into its saved captions and withdraw it independently of other renders", async ({
  page: tv,
}) => {
  const owner = await tv.context().newPage();
  const restored = (await dashboard(owner)).candidates.filter((c) =>
    c.title.startsWith("Río de verano"),
  );
  expect(restored).toHaveLength(5);
  const first = restored.find((c) => c.revision === 1)!;
  const second = restored.find((c) => c.revision === 2 && !c.playbackOnly)!;
  const alternate = restored.find((c) => c.playbackOnly)!;
  const without = restored.find((c) => c.revision === 3)!;
  const damaged = restored.find((c) => c.revision === 4)!;
  expect(first.artifactId).toBe(second.artifactId);
  expect(first.captionSha256).not.toBe(second.captionSha256);
  expect(without.captionSha256).toBeUndefined();
  expect(damaged.captionSha256).toBeDefined();
  expect(alternate.captionSha256).toBeUndefined();
  expect(alternate.artifactId).not.toBe(second.artifactId);
  expect(alternate.sha256).toBe(second.sha256);

  const revisionLink = manager + "/#" + first.project + "/2";
  await owner.goto(revisionLink);
  await expect(
    owner.getByText(/No se encontró la versión solicitada/),
  ).toBeVisible();
  await owner.goto(revisionLink + "/" + second.artifactId);
  await owner.reload();
  await expect(owner.getByText(/Desde Studio/)).toContainText("Versión 2");
  await tv.goto(receiver);
  const code = (await tv.locator(".code").innerText()).replaceAll(" ", "");
  await button(owner, "Vincular TV").click();
  await owner.getByLabel("Código de la TV").fill(code);
  await owner.getByLabel("Nombre de la pantalla").fill("Galería");
  await button(owner, "Autorizar pantalla").click();
  await expect(tv.getByText(/Todo listo/)).toBeVisible();
  const screen = async () =>
    (await dashboard(owner)).screens.find((s) => s.name === "Galería")!;
  const screenId = (await screen()).id;
  const share = button(owner, "Compartir con Galería");
  const cc = owner.getByLabel(/Incluir los subtítulos/);
  await expect(cc).not.toBeChecked();
  await cc.check();
  await share.click();
  await expect(button(tv, "Ver juntos")).toBeFocused();
  const [grant] = (await screen()).grants;
  expect(grant.artifactId).toBe(second.artifactId);
  expect(grant.captionSha256).toBe(second.captionSha256);
  expect(grant.film).not.toHaveProperty("captionLanguage");
  const session = await tv.request.post(receiver + "/watch/remote", {
    headers: { Origin: receiver },
    data: { action: "session" },
  });
  expect(await session.json()).toEqual({
    state: "ready",
    name: "Galería",
    guest: false,
    films: [grant.film],
  });
  const watch = (id: string, file: string) =>
    tv.request.get(receiver + "/watch/" + id + "/" + file);
  const caption = await watch(grant.film.id, "captions.vtt");
  expect(await caption.text()).toContain("Recuerdo 2.");
  expect(await caption.text()).not.toContain("Volvemos al atardecer.");
  expect((await watch(grant.film.id, "es.srt")).status()).toBe(404);
  const select = async (revision: number) => {
    await owner
      .getByLabel("Exportación de Studio")
      .selectOption({ label: first.title + " · v" + revision + " · 0:15" });
  };
  await select(4);
  await cc.check();
  await share.click();
  await expect(owner.getByRole("alert")).toBeVisible();
  await button(owner, "Vincular TV").click();
  await expect(owner.getByRole("alert")).toContainText("Galería");
  await button(owner, "Galería").click();
  await expect(owner.getByRole("alert")).toContainText("Galería");
  await button(owner, "Cerrar aviso").click();
  await select(3);
  await expect(cc).toHaveCount(0);
  await select(1);
  await expect(cc).not.toBeChecked();
  const stale = await owner.request.post(manager + "/manage", {
    headers: { Origin: manager },
    data: {
      action: "publish",
      project: first.project,
      revision: first.revision,
      artifactId: first.artifactId,
      sha256: first.sha256,
      title: first.title,
      screen: screenId,
      days: 1,
      chapters: ["A", "B", "C"],
      cover: 0,
      subtitles: true,
      captionSha256: second.captionSha256,
    },
  });
  expect(stale.status()).toBe(404);
  expect((await screen()).grants).toHaveLength(1);
  await share.click();
  await expect(owner.locator(".grant")).toHaveCount(2);
  const earlier = (await screen()).grants[0];
  expect(earlier.revision).toBe(1);
  expect((await watch(earlier.film.id, "captions.vtt")).status()).toBe(404);
  await owner.getByLabel("Exportación de Studio").selectOption({
    label:
      alternate.title + " · v2 · 0:15 · " + alternate.artifactId.slice(0, 8),
  });
  await expect(cc).toHaveCount(0);
  await owner.getByText("Vista previa de la portada").click();
  await expect(owner.getByAltText("Portada")).toBeVisible();
  await share.click();
  await expect(owner.locator(".grant")).toHaveCount(3);
  await capture(owner, "09-restored-grants");
  const other = (await screen()).grants[0];
  expect(other.film.chapters).toEqual([]);
  expect((await watch(other.film.id, "captions.vtt")).status()).toBe(404);
  await owner
    .locator(".grant")
    .filter({ hasText: "Con subtítulos" })
    .getByRole("button", { name: "Retirar", exact: true })
    .click();
  await expect(owner.locator(".grant")).toHaveCount(2);
  for (const file of ["film.mp4", "captions.vtt", "0.jpg"])
    expect((await watch(grant.film.id, file)).status()).toBe(404);
  expect((await watch(earlier.film.id, "film.mp4")).status()).toBe(200);
  await expect(
    tv.getByRole("heading", { name: alternate.title }),
  ).toBeVisible();
  await expect(tv.getByText("Volver a un momento")).toHaveCount(0);
  await capture(tv, "10-alternate");
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await button(owner, "Desvincular pantalla").click();
  await button(owner, "Confirmar desvinculación").click();
  await expect(tv.locator(".code")).toBeVisible();
  expect((await watch(other.film.id, "film.mp4")).status()).toBe(404);
});

test("return to the last unfinished film and its captions until withdrawal", async ({
  page: tv,
}) => {
  const owner = await screening(tv, "Salón");
  const firstPoster = await tv.locator(".poster").getAttribute("src");
  await owner
    .getByLabel("Exportación de Studio")
    .selectOption({ label: "Paseo al río · v3 · 0:15" });
  await button(owner, "Compartir con Salón").click();
  await expect(button(tv, "Películas (2)")).toBeVisible();
  await tv.reload();
  await expect(tv.getByRole("heading")).toHaveText("Paseo al río");
  await button(tv, "Películas (2)").click();
  await tv.keyboard.press("ArrowDown");
  await select(tv);
  await expect(tv.getByRole("heading")).toHaveText("Al caer la tarde");
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await select(tv);
  await tv.locator("video").evaluate((v: HTMLVideoElement) => {
    v.currentTime = 6;
  });
  await tv.keyboard.press("ArrowUp");
  const cue = tv.locator(".subtitles");
  await expect(cue).toHaveText("Volvemos al atardecer.");
  await expect
    .poll(
      async () =>
        (await dashboard(owner)).screens.find((s) => s.name === "Salón")!
          .grants[1].film.position,
    )
    .toBe(180);

  let elapsed = 6;
  const resume = async () => {
    await expect(button(tv, "Continuar")).toBeFocused();
    await expect(tv.getByRole("heading")).toHaveText("Al caer la tarde");
    await expect(tv.locator(".poster")).toHaveAttribute("src", firstPoster!);
    await expect(tv.getByText(/Quedan/)).toBeVisible();
    await select(tv);
    await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
    await select(tv);
    await expect(cue).toHaveText("Volvemos al atardecer.");
    const resumed = await state(tv);
    expect(resumed.paused).toBe(true);
    expect(Math.abs(resumed.time - elapsed)).toBeLessThan(1);
    elapsed = resumed.time;
  };
  await tv.reload();
  await resume();
  const visibility = (hidden: boolean) =>
    tv.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      document.dispatchEvent(new Event("visibilitychange"));
      if (!hidden) Reflect.deleteProperty(document, "hidden");
    }, hidden);
  await visibility(true);
  await expect(tv.locator("video,img")).toHaveCount(0);
  await visibility(false);
  await resume();
  let offline = true;
  await tv.route("**/watch/remote", async (route) => {
    if (offline && route.request().postDataJSON().action === "session")
      await route.abort();
    else await route.continue();
  });
  await expect(tv.getByText("Sin conexión")).toBeVisible();
  // Let session polling restore the cover. The manual retry can disappear
  // as soon as the next successful poll arrives.
  offline = false;
  await resume();
  await tv.keyboard.press("Escape");
  await button(tv, "Películas (2)").click();
  await expect(
    tv.getByRole("button", { name: /Al caer la tarde.*Quedan/ }),
  ).toBeFocused();
  offline = true;
  await expect(tv.getByText("Sin conexión")).toBeVisible();
  await owner
    .locator(".grant")
    .filter({ hasText: "Al caer la tarde" })
    .getByRole("button", { name: "Retirar", exact: true })
    .click();
  await expect(owner.locator(".grant")).toHaveCount(1);
  offline = false;
  await expect(button(tv, "Ver juntos")).toBeFocused();
  expect(
    await tv.evaluate(() => localStorage.getItem("heirloom.tv.captions")),
  ).toBeNull();
  await expect(tv.locator("body")).not.toContainText("Al caer la tarde");
  await expect(tv.locator(".poster")).not.toHaveAttribute("src", firstPoster!);
  const captions: string[] = [];
  tv.on("request", (req) => {
    if (req.url().endsWith(".vtt")) captions.push(req.url());
  });
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await tv.keyboard.press("ArrowUp");
  await expect(tv.locator("track,[aria-pressed]")).toHaveCount(0);
  expect(captions).toEqual([]);
});

async function captionedPair(tv: Page, name: string, title?: string) {
  const owner = await screening(tv, name);
  await owner.getByLabel("Exportación de Studio").selectOption({
    label: "Paseo al río · v3 · 0:15",
  });
  if (title) await owner.getByLabel("Título en la TV").fill(title);
  await owner.getByLabel(/Incluir los subtítulos/).check();
  await button(owner, "Compartir con " + name).click();
  await expect(button(tv, "Películas (2)")).toBeVisible();
  const { grants } = (await dashboard(owner)).screens.find(
    (screen) => screen.name === name,
  )!;
  return { owner, first: grants[1].film, second: grants[0].film };
}

const captionMarker = (tv: Page) =>
  tv.evaluate(() => localStorage.getItem("heirloom.tv.captions"));

const captionRequests = (tv: Page) => {
  const requests: string[] = [];
  tv.on("request", (req) => {
    if (req.url().endsWith("/captions.vtt")) requests.push(req.url());
  });
  return requests;
};

test("keep subtitles on the playing film when an earlier film is withdrawn", async ({
  page: tv,
}) => {
  const tracks = captionRequests(tv);
  const { owner, first, second } = await captionedPair(
    tv,
    "Cine con subtítulos",
  );
  const track = (id: string) => receiver + "/watch/" + id + "/captions.vtt";
  const pauseAtCue = async () => {
    await select(tv);
    await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
    await select(tv);
    await tv.locator("video").evaluate((v: HTMLVideoElement) => {
      v.currentTime = 6;
    });
  };
  const cue = tv.locator(".subtitles");
  await pauseAtCue();
  expect(tracks).toEqual([]);
  await tv.keyboard.press("ArrowUp");
  await expect(cue).toHaveText("Volvemos al atardecer.");
  expect(await captionMarker(tv)).toBe(first.id);

  await tv.keyboard.press("Escape");
  await button(tv, "Películas (2)").click();
  await tv.getByRole("button", { name: /Paseo al río/ }).click();
  await expect(tv.getByRole("heading")).toHaveText(second.title);
  expect(await captionMarker(tv)).toBe(first.id);
  expect(tracks).toEqual([track(first.id)]);
  await tv.route(track(second.id), (route) => route.abort(), { times: 1 });
  await pauseAtCue();
  await expect(tv.getByRole("alert")).toContainText("subtítulos");
  expect(await captionMarker(tv)).toBe(first.id);
  await tv.keyboard.press("ArrowUp");
  await expect(cue).toHaveText("See you by the river.");
  expect(tracks).toEqual([track(first.id), track(second.id), track(second.id)]);

  // Keep the fixture's short cue visible during session revalidation.
  await tv.locator("video").evaluate((v: HTMLVideoElement) => {
    v.playbackRate = 0.25;
  });
  await select(tv);
  await expect.poll(async () => (await state(tv)).paused).toBe(false);
  await owner
    .locator(".grant")
    .filter({ hasText: first.title })
    .getByRole("button", { name: "Retirar", exact: true })
    .click();
  await expect(owner.locator(".grant")).toHaveCount(1);
  await tv.waitForResponse(
    async (res) =>
      res.url() === receiver + "/watch/remote" &&
      res.request().postDataJSON().action === "session" &&
      (await res.json()).films?.length === 1,
  );
  await expect.poll(() => captionMarker(tv)).toBe(second.id);
  await expect(cue).toHaveText("See you by the river.");
  expect((await state(tv)).paused).toBe(false);
  expect((await tv.request.get(track(first.id))).status()).toBe(404);
  await tv.context().setOffline(true);
  await expect(tv.getByText("Sin conexión")).toBeVisible();
  await tv.context().setOffline(false);
  await expect(button(tv, "Continuar")).toBeFocused();
  await tv.reload();
  await expect(button(tv, "Continuar")).toBeFocused();
  expect(tracks).toHaveLength(3);
  await pauseAtCue();
  await expect(cue).toHaveText("See you by the river.");
  expect(tracks.slice(3)).toEqual([track(second.id)]);
  await tv.keyboard.press("ArrowUp");
  await expect(cue).toHaveCount(0);
  expect(await captionMarker(tv)).toBeNull();
});

test("withdraw a caption choice before the next film plays", async ({
  page: tv,
}) => {
  const tracks = captionRequests(tv);
  const { owner, first, second } = await captionedPair(tv, "Otra sesión");
  // Restore the single ID saved by an earlier receiver.
  await tv.evaluate(
    (id) => localStorage.setItem("heirloom.tv.captions", id),
    first.id,
  );
  await tv.reload();
  await expect(tv.getByRole("heading")).toHaveText(second.title);
  expect(await captionMarker(tv)).toBe(first.id);
  await owner
    .locator(".grant")
    .filter({ hasText: first.title })
    .getByRole("button", { name: "Retirar", exact: true })
    .click();
  await expect.poll(() => captionMarker(tv)).toBeNull();
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await expect(tv.locator("video track")).toHaveCount(0);
  expect(tracks).toEqual([]);
});

for (const mode of ["guest", "storage disabled"] as const) {
  test("remember captions in memory with " + mode, async ({ page: tv }) => {
    if (mode === "storage disabled") {
      await tv.addInitScript(() => {
        Object.defineProperty(window, "localStorage", {
          get() {
            throw new DOMException("Storage unavailable", "SecurityError");
          },
        });
      });
    }
    await screening(tv, "Cine de visita", mode === "guest");
    const track = tv.locator("video track");
    await select(tv);
    await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
    await expect(track).toHaveCount(0);
    await tv.keyboard.press("ArrowUp");
    await expect(track).toHaveJSProperty("readyState", 2);
    await tv.keyboard.press("Escape");
    await select(tv);
    await expect(track).toHaveJSProperty("readyState", 2);
    if (mode === "guest") {
      expect(await captionMarker(tv)).toBeNull();
      await tv.keyboard.press("Escape");
      await button(tv, "Salir").click();
      await expect(tv.locator(".code")).toBeVisible();
    } else {
      await tv.reload();
      await expect(tv.getByRole("heading")).toHaveText("Al caer la tarde");
      await select(tv);
      await expect
        .poll(async () => (await state(tv)).frames)
        .toBeGreaterThan(0);
      await expect(track).toHaveCount(0);
    }
  });
}

test("explain a failed caption fetch and retry without interrupting the film", async ({
  page: tv,
}) => {
  const owner = await screening(tv, "Subtítulos");
  await expect(tv.locator(".title")).toContainText("Subtítulos en español");
  await tv.route("**/captions.vtt", (route) => route.abort(), { times: 1 });
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await tv.keyboard.press("ArrowUp");
  await expect(tv.getByRole("alert")).toContainText("subtítulos", {
    timeout: 3000,
  });
  expect((await state(tv)).paused).toBe(false);
  await select(tv);
  await tv.locator("video").evaluate((v: HTMLVideoElement) => {
    v.currentTime = 6;
  });
  await tv.keyboard.press("ArrowUp");
  await expect(tv.locator(".subtitles")).toHaveText("Volvemos al atardecer.");
  await expect(
    tv.getByRole("button", { name: /Ocultar subtítulos en español/i }),
  ).toHaveAttribute("aria-pressed", "true");
  await expect(tv.getByRole("alert")).toHaveCount(0);
  expect((await state(tv)).paused).toBe(true);
  await button(owner, "Desvincular pantalla").click();
  await button(owner, "Confirmar desvinculación").click();
  await expect(tv.locator(".code")).toBeVisible();
  expect(
    await tv.evaluate(() => localStorage.getItem("heirloom.tv.captions")),
  ).toBeNull();
});

async function stallFilm(tv: Page) {
  const blocked = gate();
  let first = true,
    recovered = false;
  await tv.route("**/film.mp4", async (route) => {
    if (first) {
      first = false;
      const response = await route.fetch({
        headers: { Range: "bytes=0-131071" },
      });
      expect(response.status()).toBe(206);
      return route.fulfill({ response });
    }
    if (recovered) return route.continue();
    await blocked.wait;
    await route.abort();
  });
  return () => {
    recovered = true;
    blocked.release();
  };
}

test("a stalled media range offers remote retry at the same frame while the session stays live", async ({
  page: tv,
}) => {
  const owner = await screening(tv, "Interrupción");
  let sessions = 0;
  tv.on("response", (response) => {
    if (
      response.ok() &&
      response.url().endsWith("/watch/remote") &&
      response.request().postDataJSON().action === "session"
    )
      sessions++;
  });
  const restore = await stallFilm(tv);
  try {
    await select(tv);
    await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.2);
    await expect(tv.getByRole("status")).toHaveText("Cargando película…");
    const stopped = (await state(tv)).time;
    const polls = sessions;
    const retry = button(tv, "Reintentar");
    await expect(retry).toBeFocused({ timeout: 12000 });
    expect(sessions - polls).toBeGreaterThan(1);
    restore();
    await select(tv);
    await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
    const resumed = await state(tv);
    expect(Math.abs(resumed.time - stopped)).toBeLessThan(1);
    expect(resumed.paused).toBe(false);
    await expect
      .poll(async () => (await state(tv)).time)
      .toBeGreaterThan(stopped);
    await expect(retry).toHaveCount(0);
    await tv.keyboard.press("Escape");
    await expect(button(tv, "Continuar")).toBeFocused();
    await tv.route("**/film.mp4", (route) => route.abort());
    await select(tv);
    await expect(retry).toBeFocused();
    await button(owner, "Retirar").click();
    await expect(tv.getByText(/Todo listo/)).toBeVisible();
    await expect(tv.locator("video,img")).toHaveCount(0);
    await expect(retry).toHaveCount(0);
  } finally {
    restore();
  }
});

test("retry a stalled seek without starting a deliberately paused film", async ({
  page: tv,
}) => {
  await screening(tv, "En pausa");
  const restore = await stallFilm(tv);
  try {
    await select(tv);
    await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.2);
    await select(tv);
    const paused = await state(tv);
    expect(paused.paused).toBe(true);
    await tv.keyboard.press("ArrowRight");
    const retry = button(tv, "Reintentar");
    await expect(retry).toBeFocused({ timeout: 12000 });
    restore();
    await select(tv);
    await expect
      .poll(async () =>
        tv.locator("video").evaluate((v: HTMLVideoElement) => v.readyState),
      )
      .toBeGreaterThan(1);
    const resumed = await state(tv);
    expect(resumed.paused).toBe(true);
    expect(Math.abs(resumed.time - paused.time - 10)).toBeLessThan(1);
  } finally {
    restore();
  }
});

test("review a recovered film's saved local translation and authorize it for one TV", async ({
  page: tv,
  browser,
  request,
}) => {
  const owner = await browser.newPage({
    viewport: { width: 360, height: 800 },
  });
  const { candidates } = await dashboard(owner);
  const film = candidates.find((c) => c.ownerCaptionGeneration === 1)!;
  const selection = {
    project: film.project,
    revision: film.revision,
    artifactId: film.artifactId,
    sha256: film.sha256,
  };
  const review = { action: "review-captions", ...selection };
  const manage = manager + "/manage";
  for (const url of [receiver + "/manage", receiver + "/watch/remote"])
    expect(
      (
        await request.post(url, { data: review, headers: { Origin: receiver } })
      ).status(),
    ).toBe(404);
  expect(
    (
      await request.post(manage, {
        data: review,
        headers: { Origin: receiver },
      })
    ).status(),
  ).toBe(404);
  await owner.goto(
    manager + "/#" + film.project + "/" + film.revision + "/" + film.artifactId,
  );
  await tv.goto(receiver);
  const code = (await tv.locator(".code").innerText()).replaceAll(" ", "");
  await button(owner, "Vincular TV").click();
  await owner.getByLabel("Código de la TV").fill(code);
  await owner.getByLabel("Nombre de la pantalla").fill("Con traducción");
  await button(owner, "Autorizar pantalla").click();
  const localReview = button(owner, "Revisar la pista local");
  const include = owner.getByLabel("Incluir esta pista local en la TV");
  const studio = owner.getByLabel("Incluir los subtítulos de Studio");
  const share = button(owner, "Compartir con Con traducción");
  const screen = async () =>
    (await dashboard(owner)).screens.find((s) => s.name === "Con traducción")!;
  await localReview.click();
  await expect(
    owner.getByRole("list", { name: "Frases de la pista local" }),
  ).toContainText("We came back at dusk.");
  await expect(include).not.toBeChecked();
  await expect(studio).not.toBeChecked();
  expect((await screen()).grants).toHaveLength(0);
  await share.click();
  await expect(owner.locator(".grant")).toHaveCount(1);
  const withoutCaptions = (await screen()).grants[0];
  const cc = (id: string) => receiver + "/watch/" + id + "/captions.vtt";
  expect(withoutCaptions.film.subtitles).toBe(false);
  expect((await tv.request.get(cc(withoutCaptions.film.id))).status()).toBe(
    404,
  );
  await button(owner, "Retirar").click();
  await expect(owner.locator(".grant")).toHaveCount(0);
  await localReview.click();
  await studio.check();
  await include.check();
  await expect(studio).not.toBeChecked();
  const changeSavedTrack = (generation: number, text: string | null) => {
    const edition = {
      projectId: film.project,
      revision: film.revision,
      artifactId: film.artifactId,
      sha256: film.sha256,
    };
    const track = text && {
      language: "en",
      cues: [{ inFrame: 0, outFrame: 420, text }],
    };
    execFileSync(
      process.execPath,
      [
        "--import",
        "tsx",
        "--input-type=module",
        "-e",
        'import {writeOwnerCaptionTrack} from "./src/server/owner-captions.ts"; await writeOwnerCaptionTrack(JSON.parse(process.argv[1]));',
        JSON.stringify({ edition, generation, track }),
      ],
      { env: { ...process.env, WORKSPACE_ROOT: fixtureLibrary } },
    );
  };
  // Freeze the submitted review while a second owner process saves a correction.
  await owner.route("**/manage", async (route) => {
    if (route.request().postDataJSON().action === "publish") {
      changeSavedTrack(1, "We returned at dusk.");
    }
    return route.continue();
  });
  await share.click();
  await expect(
    owner.getByRole("alert").filter({
      hasText: "La pista local cambió antes de completar la entrega",
    }),
  ).toBeVisible();
  await owner.unroute("**/manage");
  expect((await screen()).grants).toHaveLength(0);
  await localReview.click();
  await expect(
    owner.getByRole("list", { name: "Frases de la pista local" }),
  ).toContainText("We returned at dusk.");
  await expect(include).not.toBeChecked();
  await include.check();
  await share.click();
  await expect(owner.locator(".grant")).toHaveCount(1);
  const grant = (await screen()).grants[0];
  expect(grant.film).toMatchObject({ subtitles: true, captionLanguage: "en" });
  const address = cc(grant.film.id);
  expect((await request.get(address)).status()).toBe(404);
  changeSavedTrack(2, null);
  const response = await tv.request.get(address);
  expect(response.headers()["cache-control"]).toContain("no-store");
  expect(await response.text()).toBe(
    "WEBVTT\n\n00:00:00.000 --> 00:00:14.000\nWe returned at dusk.\n\n",
  );
  await expect(button(tv, "Ver juntos")).toBeFocused();
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await tv.keyboard.press("ArrowUp");
  await expect(tv.locator(".subtitles")).toHaveText("We returned at dusk.");
  expect(await tv.locator("video track").getAttribute("srclang")).toBe("en");
  await button(owner, "Retirar").click();
  await expect(owner.locator(".grant")).toHaveCount(0);
  expect((await tv.request.get(address)).status()).toBe(404);
  await owner.close();
});

async function openFamilyNight(tv: Page, proof = false) {
  const shelf = tv.getByRole("button", { name: /^Películas \(/ });
  await expect(tv.locator(".home [data-start]")).toBeFocused();
  for (
    let i = 0;
    i < 3 && !(await shelf.evaluate((b) => b === document.activeElement));
    i++
  )
    await tv.keyboard.press("ArrowRight");
  await expect(shelf).toBeFocused();
  await select(tv);
  await expect(
    tv.getByRole("heading", { name: "Películas en casa" }),
  ).toBeVisible();
  if (proof) await capture(tv, "family-night-shelf");
  const entry = button(tv, "Noche en familia");
  await expect(entry).toBeVisible({ timeout: 3000 });
  for (
    let i = 0;
    i < 5 && !(await entry.evaluate((b) => b === document.activeElement));
    i++
  )
    await tv.keyboard.press("ArrowUp");
  await expect(entry).toBeFocused();
  await select(tv);
  await expect(tv.getByRole("status")).toHaveText("0 cortos · 0:00 en total");
}

async function shareShort(
  owner: Page,
  room: string,
  label: string,
  title: string,
) {
  await owner.getByLabel("Exportación de Studio").selectOption({ label });
  await owner.getByLabel("Título en la TV").fill(title);
  await button(owner, "Compartir con " + room).click();
  await expect(
    owner.locator(".grant").filter({ hasText: title }),
  ).toBeVisible();
}

async function reviewShorts(tv: Page, count = 2) {
  await openFamilyNight(tv);
  for (let i = 0; i < count; i++) {
    await select(tv);
    await tv.keyboard.press("ArrowDown");
  }
  await expect(button(tv, "Revisar programa")).toBeFocused();
  await select(tv);
  await expect(button(tv, "Empezar la noche")).toBeFocused();
}

async function lastMoment(tv: Page) {
  await tv.locator("video").evaluate((video: HTMLVideoElement) => {
    video.currentTime = video.duration - 0.3;
  });
}

const mediaLog = (tv: Page) => {
  const urls: string[] = [];
  tv.on("request", (request) => {
    if (request.url().endsWith("/film.mp4")) urls.push(request.url());
  });
  return urls;
};
const movieUrl = (id: string) => receiver + "/watch/" + id + "/film.mp4";

test("family night screens only the chosen films in order, from the beginning, and stops", async ({
  page: tv,
}) => {
  await tv.setViewportSize({ width: 1280, height: 720 });
  const room = "Sala del patio";
  const longTitle =
    "Un amanecer de noviembre en nuestro viejo embarcadero del pueblo";
  const { owner, first, second } = await captionedPair(tv, room, longTitle);
  expect(second.title).toBe(longTitle);
  await shareShort(
    owner,
    room,
    "Solo en Studio · v3 · 0:15",
    "Las farolas del paseo",
  );
  for (const film of [first, second]) {
    expect(
      (
        await tv.request.post(receiver + "/watch/remote", {
          headers: { Origin: receiver },
          data: {
            action: "progress",
            film: film.id,
            position: 240,
            order: Date.now(),
          },
        })
      ).ok(),
    ).toBe(true);
  }
  await tv.reload();
  await expect(button(tv, "Continuar")).toBeFocused();
  const media = mediaLog(tv);
  const captions = captionRequests(tv);
  await openFamilyNight(tv, true);
  await expect(button(tv, "Revisar programa")).toBeDisabled();
  const picking = tv.getByRole("list", { name: "Cortos para elegir" });
  await expect(
    picking.getByRole("button", { name: /Las farolas/ }),
  ).toBeFocused();
  await tv.keyboard.press("ArrowDown");
  await select(tv);
  await tv.keyboard.press("ArrowDown");
  await select(tv);
  await tv.keyboard.press("ArrowUp");
  await select(tv);
  await expect(tv.getByRole("status")).toHaveText("1 corto · 0:15 en total");
  await select(tv);
  await expect(tv.getByRole("status")).toHaveText("2 cortos · 0:30 en total");
  await capture(tv, "family-night-choices-720");
  await tv.keyboard.press("ArrowDown");
  await tv.keyboard.press("ArrowDown");
  await expect(button(tv, "Revisar programa")).toBeFocused();
  await select(tv);
  const order = tv.getByRole("list", { name: "Orden de reproducción" });
  await expect(order.locator("li strong")).toHaveText([
    first.title,
    second.title,
  ]);
  await expect(order.locator(".program-place")).toHaveText([
    "Puesto 1",
    "Puesto 2",
  ]);
  await expect(tv.getByRole("status")).toHaveText("2 cortos · 0:30 en total");
  await expect(button(tv, "Empezar la noche")).toBeFocused();
  expect(media).toEqual([]);
  await expect(tv.locator("video,track")).toHaveCount(0);
  await expect(tv.locator("body")).not.toContainText("Borrador privado");
  for (const [width, height] of [
    [1280, 720],
    [1920, 1080],
  ]) {
    await tv.setViewportSize({ width, height });
    await capture(tv, "family-night-review-" + height);
    const rectangles = await tv
      .locator("h1,.program-title p,li strong,.program-total,footer button")
      .evaluateAll((items) =>
        items.map((item) => {
          const { x, y, right, bottom } = item.getBoundingClientRect();
          return [x, y, right, bottom];
        }),
      );
    for (const [x, y, right, bottom] of rectangles) {
      expect(x).toBeGreaterThanOrEqual(width * 0.05);
      expect(y).toBeGreaterThanOrEqual(height * 0.05);
      expect(right).toBeLessThanOrEqual(width * 0.95);
      expect(bottom).toBeLessThanOrEqual(height * 0.95);
    }
  }
  await select(tv);
  await expect(tv.locator("video")).toHaveAttribute(
    "src",
    "/watch/" + first.id + "/film.mp4",
  );
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  expect((await state(tv)).time).toBeLessThan(2);
  await select(tv);
  await expect(tv.getByText("Noche en familia · 1 de 2")).toBeVisible();
  await tv.keyboard.press("ArrowUp");
  await expect(tv.locator("video track")).toHaveJSProperty("readyState", 2);
  await expect(tv.locator("video track")).toHaveAttribute("srclang", "es");
  await shareShort(
    owner,
    room,
    "Río de verano · Recuperada · v1 · 0:15",
    "El último farol",
  );
  await tv.keyboard.press("ArrowRight");
  const paused = (await state(tv)).time;
  await tv.keyboard.press("Escape");
  await expect(button(tv, "Seguir con el programa")).toBeFocused();
  await expect(tv.locator("video")).toHaveCount(0);
  await capture(tv, "family-night-leave");
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  expect((await state(tv)).paused).toBe(true);
  expect(Math.abs((await state(tv)).time - paused)).toBeLessThan(0.5);
  await lastMoment(tv);
  await select(tv);
  await expect(tv.locator("video")).toHaveAttribute(
    "src",
    "/watch/" + second.id + "/film.mp4",
  );
  await expect(tv.locator("video track")).toHaveAttribute("srclang", "en");
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  expect((await state(tv)).time).toBeLessThan(2);
  await lastMoment(tv);
  await expect(
    tv.getByRole("heading", { name: "Fin de la noche en familia" }),
  ).toBeVisible();
  await expect(button(tv, "Terminar")).toBeFocused();
  await expect(tv.locator("video,track,img")).toHaveCount(0);
  await capture(tv, "family-night-end");
  await expect
    .poll(async () => {
      const screen = (await dashboard(owner)).screens.find(
        (s) => s.name === room,
      )!;
      return screen.grants
        .filter((g) => [first.id, second.id].includes(g.film.id))
        .map((g) => g.film.position);
    })
    .toEqual([0, 0]);
  // Observe another complete session poll after the final frame.
  await tv.waitForResponse(
    (r) =>
      r.url().endsWith("/watch/remote") &&
      r.request().postDataJSON().action === "session",
  );
  expect([...new Set(media)]).toEqual([
    movieUrl(first.id),
    movieUrl(second.id),
  ]);
  expect([...new Set(captions)]).toEqual(
    [first, second].map(
      (film) => receiver + "/watch/" + film.id + "/captions.vtt",
    ),
  );
  await expect(tv.locator("video")).toHaveCount(0);
  await select(tv);
  await expect(button(tv, "Volver a Heirloom")).toBeFocused();
});

test("family night rechecks all grants before advancing and stops when the next film is withdrawn", async ({
  page: tv,
}) => {
  const {
    owner,
    first: nextFilm,
    second: openingFilm,
  } = await captionedPair(tv, "La sobremesa");
  const media = mediaLog(tv);
  await reviewShorts(tv);
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await select(tv);
  expect((await state(tv)).paused).toBe(true);
  await lastMoment(tv);
  const permission = gate();
  await tv.route("**/watch/remote", async (route) => {
    if (route.request().postDataJSON().action === "session")
      await permission.wait;
    await route.continue();
  });
  try {
    await select(tv);
    await expect(tv.getByRole("status")).toHaveText("Comprobando el programa…");
    await expect(tv.locator("video,img,track")).toHaveCount(0);
    expect([...new Set(media)]).toEqual([movieUrl(openingFilm.id)]);
    await owner
      .locator(".grant")
      .filter({ hasText: nextFilm.title })
      .getByRole("button", { name: "Retirar", exact: true })
      .click();
    await expect(owner.locator(".grant")).toHaveCount(1);
  } finally {
    permission.release();
  }
  await expect(
    tv.getByRole("heading", { name: "El programa se ha detenido" }),
  ).toBeVisible();
  await expect(tv.locator("body")).not.toContainText(nextFilm.title);
  await expect(tv.locator("video,img,track")).toHaveCount(0);
  expect([...new Set(media)]).toEqual([movieUrl(openingFilm.id)]);
  expect((await tv.request.head(movieUrl(nextFilm.id))).status()).toBe(404);
  await capture(tv, "family-night-withdrawn");
  await select(tv);
  await expect(
    tv.getByRole("heading", { name: "Películas en casa" }),
  ).toBeVisible();
  await expect(button(tv, "Noche en familia")).toHaveCount(0);
  await expect(tv.locator("video")).toHaveCount(0);
});

test("family night retries the same film and stops if a previously played grant is withdrawn", async ({
  page: tv,
}) => {
  const room = "Los primos";
  const { owner, second: middleFilm } = await captionedPair(tv, room);
  await shareShort(
    owner,
    room,
    "Solo en Studio · v3 · 0:15",
    "El patio al sol",
  );
  await expect(button(tv, "Películas (3)")).toBeVisible();
  const [opening] = (await dashboard(owner)).screens.find(
    (s) => s.name === room,
  )!.grants;
  const openingFilm = opening.film;
  const media = mediaLog(tv);
  await reviewShorts(tv, 3);
  await expect(tv.getByRole("status")).toHaveText("3 cortos · 0:45 en total");
  await tv.route(movieUrl(openingFilm.id), (route) => route.abort(), {
    times: 1,
  });
  await select(tv);
  await expect(button(tv, "Reintentar")).toBeFocused();
  expect(media).toEqual([movieUrl(openingFilm.id)]);
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await lastMoment(tv);
  await expect(tv.locator("video")).toHaveAttribute(
    "src",
    "/watch/" + middleFilm.id + "/film.mp4",
  );
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await select(tv);
  await owner
    .locator(".grant")
    .filter({ hasText: openingFilm.title })
    .getByRole("button", { name: "Retirar", exact: true })
    .click();
  await expect(
    tv.getByRole("heading", { name: "El programa se ha detenido" }),
  ).toBeVisible();
  await expect(tv.locator("video,img,track")).toHaveCount(0);
  await expect(tv.locator("body")).not.toContainText(openingFilm.title);
  expect([...new Set(media)]).toEqual([
    movieUrl(openingFilm.id),
    movieUrl(middleFilm.id),
  ]);
});

test("family night forgets the selection on leaving, tab changes, disconnect and unlink", async ({
  page: tv,
}) => {
  const { owner, first, second } = await captionedPair(tv, "El porche");
  const media = mediaLog(tv);
  await reviewShorts(tv);
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await tv.keyboard.press("ArrowDown");
  await expect(button(tv, "Seguir con el programa")).toBeFocused();
  await tv.keyboard.press("ArrowRight");
  await expect(button(tv, "Salir del programa")).toBeFocused();
  await select(tv);
  await expect(
    tv.getByRole("heading", { name: "Películas en casa" }),
  ).toBeVisible();
  await expect(tv.locator("video")).toHaveCount(0);
  await tv.keyboard.press("Escape");
  await reviewShorts(tv);
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  // The receiver must unmount the active player while the tab is hidden.
  await tv.evaluate(() => {
    Object.defineProperty(document, "hidden", {
      value: true,
      configurable: true,
    });
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(tv.locator("video,img,track")).toHaveCount(0);
  await expect(tv.locator("body")).not.toContainText(first.title);
  await expect(tv.locator("body")).not.toContainText(second.title);
  await tv.evaluate(() => {
    Reflect.deleteProperty(document, "hidden");
    document.dispatchEvent(new Event("visibilitychange"));
  });
  await expect(tv.locator(".home")).toBeVisible();
  await expect(tv.locator("video")).toHaveCount(0);
  await reviewShorts(tv);
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await tv.context().setOffline(true);
  await expect(tv.getByRole("heading", { name: "Sin conexión" })).toBeVisible();
  await expect(tv.locator("video,img,track")).toHaveCount(0);
  await tv.context().setOffline(false);
  await expect(tv.locator(".home")).toBeVisible();
  await tv.reload();
  await expect(tv.locator(".home")).toBeVisible();
  await expect(tv.locator("video")).toHaveCount(0);
  await reviewShorts(tv);
  await button(owner, "Desvincular pantalla").click();
  await button(owner, "Confirmar desvinculación").click();
  await expect(tv.locator(".code")).toBeVisible();
  await expect(tv.locator("video,img,track")).toHaveCount(0);
  await expect(tv.locator("body")).not.toContainText(first.title);
  await expect(tv.locator("body")).not.toContainText(second.title);
  expect([...new Set(media)]).toEqual([movieUrl(second.id)]);
  expect(
    await tv.evaluate(() => [localStorage.length, sessionStorage.length]),
  ).toEqual([0, 0]);
});

test("family night keeps fractional shelf durations and enforces ten minutes at the frame boundary", async ({
  page: tv,
}) => {
  const room = "El reloj";
  const { owner, first, second } = await captionedPair(tv, room);
  await shareShort(
    owner,
    room,
    "Solo en Studio · v3 · 0:15",
    "Una mañana en el patio",
  );
  await tv.route("**/watch/remote", async (route) => {
    const response = await route.fetch();
    if (route.request().postDataJSON().action !== "session")
      return route.fulfill({ response });
    const session = await response.json();
    for (const film of session.films)
      film.frames =
        film.id === first.id ? 17784 : film.id === second.id ? 17785 : 216;
    await route.fulfill({ response, json: session });
  });
  await tv.reload();
  await expect(button(tv, "Ver juntos")).toBeFocused();
  await tv.keyboard.press("ArrowRight");
  await expect(button(tv, "Películas (3)")).toBeFocused();
  await select(tv);
  const stamp = "Versión 3 · 0:07";
  const short = tv.getByRole("button", { name: /Una mañana en el patio/ });
  await expect(short.getByText(stamp, { exact: true })).toBeVisible();
  await tv.keyboard.press("Escape");
  await openFamilyNight(tv);
  await expect(short.getByText(stamp, { exact: true })).toBeVisible({
    timeout: 3000,
  });
  await select(tv);
  await tv.keyboard.press("ArrowDown");
  const over = tv.getByRole("button", { name: /Paseo al río/ });
  await expect(over).toBeFocused();
  await expect(over).toBeDisabled();
  await expect(over).toContainText("El programa superaría los 10 min");
  await select(tv);
  await expect(tv.getByRole("status")).toHaveText("1 corto · 0:08 en total");
  await expect(button(tv, "Revisar programa")).toBeDisabled();
  await tv.keyboard.press("ArrowDown");
  await select(tv);
  await expect(tv.getByRole("status")).toHaveText("2 cortos · 10:00 en total");
  await tv.keyboard.press("ArrowDown");
  await select(tv);
  await expect(
    tv.getByRole("list", { name: "Orden de reproducción" }).locator("strong"),
  ).toHaveText(["Una mañana en el patio", first.title]);
  await expect(short.getByText(stamp, { exact: true })).toBeVisible();
  await expect(button(tv, "Empezar la noche")).toBeFocused();
  await tv.keyboard.press("Escape");
  await expect(
    tv.getByRole("list", { name: "Cortos para elegir" }),
  ).toBeVisible();
  await expect(tv.getByRole("status")).toHaveText("2 cortos · 10:00 en total");
  await expect(tv.locator("video,track")).toHaveCount(0);
});

test("family night discards a late start after Back and clears the player when its grant is withdrawn", async ({
  page: tv,
}) => {
  const { owner, second: openingFilm } = await captionedPair(tv, "Una visita");
  const media = mediaLog(tv);
  await reviewShorts(tv);
  const held = gate();
  const release = gate();
  await tv.route("**/watch/remote", async (route) => {
    if (route.request().postDataJSON().action !== "session")
      return route.continue();
    const response = await route.fetch();
    held.release();
    await release.wait;
    return route.fulfill({ response });
  });
  try {
    await select(tv);
    await expect(tv.getByRole("status")).toHaveText("Comprobando el programa…");
    await held.wait;
    await tv.keyboard.press("Escape");
    await tv.keyboard.press("ArrowRight");
    await expect(button(tv, "Salir del programa")).toBeFocused();
    await select(tv);
    await expect(
      tv.getByRole("heading", { name: "Películas en casa" }),
    ).toBeVisible();
    const delivered = tv.waitForResponse(
      (r) =>
        r.url().endsWith("/watch/remote") &&
        r.request().postDataJSON().action === "session",
    );
    release.release();
    await delivered;
    await expect(tv.locator("video")).toHaveCount(0);
    expect(media).toEqual([]);
  } finally {
    release.release();
    await tv.unroute("**/watch/remote");
  }
  await tv.keyboard.press("Escape");
  await reviewShorts(tv);
  await select(tv);
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await owner
    .locator(".grant")
    .filter({ hasText: openingFilm.title })
    .getByRole("button", { name: "Retirar", exact: true })
    .click();
  await expect(
    tv.getByRole("heading", { name: "El programa se ha detenido" }),
  ).toBeVisible();
  await expect(tv.locator("video,img,track")).toHaveCount(0);
  await expect(tv.locator("body")).not.toContainText(openingFilm.title);
  expect([...new Set(media)]).toEqual([movieUrl(openingFilm.id)]);
});

test("the owner offers one screen a bounded voice replay and withdraws it during playback", async ({
  page: tv,
  browser,
}) => {
  const owner = await screening(tv, "Salón con voz");
  const secondContext = await browser.newContext();
  const second = await secondContext.newPage();
  const secondOwner = await screening(second, "Sala sin acceso a la voz");
  const replay = button(tv, "Volver a la voz");
  const otherReplay = button(second, "Volver a la voz");
  await expect(replay).toHaveCount(0);
  const main = button(tv, "Ver juntos");
  await main.click();
  await expect.poll(async () => (await state(tv)).time).toBeGreaterThan(0.6);
  await tv.keyboard.press("Escape");
  const shared = async () =>
    (await dashboard(owner)).screens.find((s) => s.name === "Salón con voz")!
      .grants[0].film;
  await expect.poll(async () => (await shared()).position).toBeGreaterThan(0);
  const saved = await shared();
  const checking = gate();
  const commit = gate();
  await owner.route("**/manage", async (route) => {
    if (route.request().postDataJSON()?.action !== "voice-replay")
      return route.continue();
    checking.release();
    await commit.wait;
    await route.continue();
  });
  try {
    await button(owner, "Ofrecer Volver a la voz").click({ timeout: 4000 });
    await checking.wait;
    await expect(button(owner, "Ofrecer Volver a la voz")).toBeDisabled();
    // Verifying one large MP4 must leave authority over this screen available.
    await expect(button(owner, "Retirar")).toBeEnabled({ timeout: 1500 });
    await expect(button(owner, "Desvincular pantalla")).toBeEnabled();
    await button(owner, "Sala sin acceso a la voz").click();
    await expect(button(owner, "Ofrecer Volver a la voz")).toBeEnabled();
    await button(owner, "Salón con voz").click();
    await expect(button(owner, "Ofrecer Volver a la voz")).toBeDisabled();
  } finally {
    commit.release();
  }
  await expect(replay).toBeVisible();
  await expect(otherReplay).toHaveCount(0);
  const ready = await (
    await tv.request.post(receiver + "/watch/remote", {
      headers: { Origin: receiver },
      data: { action: "session" },
    })
  ).json();
  expect(ready.films[0].voiceReplay).toEqual({ start: 126, end: 260 });
  expect(JSON.stringify(ready)).not.toMatch(
    /Volvemos|sourceHash|keptMoment|clipId|mixChanges/,
  );

  const writes: unknown[] = [];
  tv.on("request", (r) => {
    if (
      r.url().endsWith("/watch/remote") &&
      r.postDataJSON()?.action === "progress"
    )
      writes.push(r.postDataJSON());
  });
  await button(tv, "Continuar").focus();
  await tv.keyboard.press("ArrowRight");
  await expect(replay).toBeFocused();
  await tv.keyboard.press("Enter");
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  expect((await state(tv)).time).toBeGreaterThanOrEqual(126 / 30 - 0.04);
  await tv.keyboard.press("ArrowLeft");
  expect((await state(tv)).time).toBeGreaterThanOrEqual(126 / 30 - 0.04);
  const lastClock = await tv.locator("video").evaluate(
    (v: HTMLVideoElement) =>
      new Promise<number>((resolve) => {
        // Sample the media clock at the player's actual stop/cleanup. Frame
        // callbacks in a background TV tab can be spaced half a second apart.
        const pause = v.pause.bind(v);
        v.pause = () => {
          const clock = v.currentTime;
          pause();
          resolve(clock);
        };
      }),
  );
  // The authorized 15-second film continues past the half-open replay end.
  expect(lastClock).toBeGreaterThan(260 / 30 - 0.15);
  expect(lastClock).toBeLessThan(260 / 30 + 0.15);
  await expect(button(tv, "Continuar")).toBeFocused({ timeout: 7000 });
  expect(writes).toEqual([]);
  await replay.click();
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await tv.locator("video").evaluate((v: HTMLVideoElement) => {
    v.playbackRate = 0.25;
  });
  await button(owner, "Retirar Volver a la voz").click();
  await expect(replay).toHaveCount(0);
  await expect(tv.locator("video")).toHaveCount(0);
  expect((await shared()).position).toBe(saved.position);
  expect(writes).toEqual([]);
  await button(owner, "Ofrecer Volver a la voz").click();
  await replay.click();
  await expect.poll(async () => (await state(tv)).frames).toBeGreaterThan(0);
  await button(owner, "Retirar").click();
  await expect(tv.getByText(/Todo listo/)).toBeVisible();
  await expect(tv.locator("video,img")).toHaveCount(0);
  await expect(button(second, "Ver juntos")).toBeVisible();
  await secondOwner.close();
  await secondContext.close();
});

test("a delayed owner offer cannot undo another tab's completed offer and withdrawal", async ({
  page: tv,
}) => {
  const owner = await screening(tv, "Voz en el salón");
  const stale = await owner.context().newPage();
  await stale.goto(manager);
  await button(stale, "Voz en el salón").click();
  const held = gate(),
    release = gate();
  await stale.route("**/manage", async (route) => {
    if (route.request().postDataJSON().action !== "voice-replay")
      return route.continue();
    held.release();
    await release.wait;
    await route.continue();
  });
  const settled = stale.waitForResponse(
    (r) =>
      r.url().endsWith("/manage") &&
      r.request().postDataJSON().action === "voice-replay",
  );
  try {
    await button(stale, "Ofrecer Volver a la voz").click();
    await held.wait;
    await button(owner, "Ofrecer Volver a la voz").click();
    await expect(button(tv, "Volver a la voz")).toBeVisible();
    await button(owner, "Retirar Volver a la voz").click();
    await expect(button(tv, "Volver a la voz")).toHaveCount(0);
  } finally {
    release.release();
  }
  expect((await settled).status()).toBe(409);
  await expect(stale.getByRole("alert")).toBeVisible();
  const screen = (await dashboard(owner)).screens.find(
    (s) => s.name === "Voz en el salón",
  )!;
  expect(screen.grants[0].film).not.toHaveProperty("voiceReplay");
});

test("concurrent pending offers remain disabled on their own screens and revocation wins", async ({
  page: tv,
  browser,
}) => {
  const owner = await screening(tv, "Oferta A");
  const otherContext = await browser.newContext();
  const other = await otherContext.newPage();
  const secondOwner = await screening(other, "Oferta B");
  const [a, b] = ["Oferta A", "Oferta B"].map((name) => ({
    name,
    held: gate(),
    release: gate(),
  }));
  const data = await dashboard(owner);
  const byFilm = new Map(
    [a, b].map((entry) => [
      data.screens.find((s) => s.name === entry.name)!.grants[0].film.id,
      entry,
    ]),
  );
  await owner.route("**/manage", async (route) => {
    const input = route.request().postDataJSON();
    if (input.action !== "voice-replay") return route.continue();
    const entry = byFilm.get(input.film)!;
    entry.held.release();
    await entry.release.wait;
    await route.continue();
  });
  const responses = [...byFilm.keys()].map((id) =>
    owner.waitForResponse((response) => {
      if (!response.url().endsWith("/manage")) return false;
      const input = response.request().postDataJSON();
      return input?.action === "voice-replay" && input.film === id;
    }),
  );
  const offer = button(owner, "Ofrecer Volver a la voz");
  try {
    await offer.click();
    await a.held.wait;
    await button(owner, b.name).click();
    await offer.click();
    await b.held.wait;
    await button(owner, a.name).click();
    await expect(offer).toBeDisabled({ timeout: 1700 });
    await button(owner, "Retirar").click();
    await expect(tv.getByText(/Todo listo/)).toBeVisible();
    await button(owner, b.name).click();
    await expect(offer).toBeDisabled();
    await button(owner, "Desvincular pantalla").click();
    await button(owner, "Confirmar desvinculación").click();
    await expect(other.locator(".code")).toBeVisible();
  } finally {
    a.release.release();
    b.release.release();
  }
  expect(
    (await Promise.all(responses)).map((response) => response.status()),
  ).toEqual([404, 404]);
  expect(
    (await dashboard(owner)).screens.find((s) => s.name === a.name)?.grants,
  ).toHaveLength(0);
  await expect(tv.getByText(/Todo listo/)).toBeVisible();
  await secondOwner.close();
  await otherContext.close();
});

test("withdrawing a focused TV shortcut returns remote focus to the film action", async ({
  page: tv,
}) => {
  const owner = await screening(tv, "Mando en casa");
  const replay = button(tv, "Volver a la voz");
  await button(owner, "Ofrecer Volver a la voz").click();
  await expect(replay).toBeVisible();
  await tv.keyboard.press("ArrowRight");
  await expect(replay).toBeFocused();
  await button(owner, "Retirar Volver a la voz").click();
  await expect(replay).toHaveCount(0);
  await expect(button(tv, "Ver juntos")).toBeFocused({ timeout: 1500 });
  await button(owner, "Ofrecer Volver a la voz").click();
  await expect(replay).toBeVisible();
  await tv.keyboard.press("ArrowUp");
  const device = button(tv, "Mando en casa");
  await expect(device).toBeFocused();
  await button(owner, "Retirar Volver a la voz").click();
  await expect(replay).toHaveCount(0);
  await expect(device).toBeFocused();
});

test("a kept pair stays private until the owner chooses one family screen", async ({
  browser,
  page: owner,
}) => {
  const { storePair, pairDigest, removePair } =
    await import("../src/server/media/private-pairs");
  const { DatabaseSync } = await import("node:sqlite");
  const { readFileSync } = await import("node:fs");
  const path = join(fixtureLibrary, "synthetic-pair.mp4");
  execFileSync("ffmpeg", [
    "-loglevel",
    "error",
    "-nostdin",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=480x270:r=30:d=12",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=600:r=48000:d=12",
    "-c:v",
    "libx264",
    "-threads",
    "1",
    "-c:a",
    "aac",
    "-movflags",
    "+faststart",
    path,
  ]);
  new DatabaseSync(join(fixtureLibrary, "private-years.sqlite")).close();
  const bytes = readFileSync(path);
  const id = storePair(fixtureLibrary, bytes, pairDigest(bytes), 360, () => {});
  const a = await browser.newPage(),
    b = await browser.newPage();
  try {
    const check = await owner.request.head(manager);
    await owner.setViewportSize({ width: 390, height: 844 });
    await owner.goto(
      manager + "/studio/" + check.headers()["x-heirloom-session"] + "/",
    );
    for (const [tv, name] of [
      [a, "Salón privado"],
      [b, "Despacho privado"],
    ] as const) {
      await tv.goto(receiver);
      const code = (await tv.locator(".code").innerText()).replaceAll(" ", "");
      await button(owner, "Vincular TV").click();
      await owner.getByLabel("Código de la TV").fill(code);
      await owner.getByLabel("Nombre de la pantalla").fill(name);
      await button(owner, "Autorizar pantalla").click();
      await expect(tv.getByText(/Todo listo/)).toBeVisible();
    }
    const choose = owner.getByLabel("Película privada en este Mac");
    await expect(choose).toHaveValue("");
    await choose.selectOption({ index: 1 });
    const title = owner.getByLabel("Título visible en esta TV");
    await title.fill("Prueba descartada");
    await button(owner, "Salón privado").click();
    await expect(choose).toHaveValue("");
    await choose.selectOption({ index: 1 });
    expect(
      await owner.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(390);
    await expect(title).toHaveValue("Dos grabaciones");
    await capture(owner, "private-choice");
    const offer = button(
      owner,
      "Mostrar Copia 1 en Salón privado hasta 24 horas",
    );
    const show = owner.waitForRequest(
      (r) =>
        r.url().endsWith("/manage") && r.postDataJSON().action === "show-pair",
    );
    await offer.click();
    const stale = (await show).postDataJSON();
    await expect(button(a, "Ver juntos")).toBeFocused();
    await expect(
      a.getByRole("heading", { name: "Dos grabaciones" }),
    ).toBeVisible();
    await expect(a.getByText(/Copia 1|Volver a la voz|Subtítulos/)).toHaveCount(
      0,
    );
    await expect
      .poll(() =>
        a
          .locator(".poster")
          .evaluate((img: HTMLImageElement) => img.naturalWidth),
      )
      .toBeGreaterThan(0);
    await capture(a, "private-cover");
    const url =
      receiver +
      (await a.locator(".poster").getAttribute("src"))!.replace(
        "0.jpg",
        "film.mp4",
      );
    expect((await b.request.get(url)).status()).toBe(404);
    await button(owner, "Despacho privado").click();
    await expect(choose).toHaveCount(0);
    await expect(owner.getByText(/Para cambiar de pantalla/)).toContainText(
      "Salón privado",
    );
    await button(owner, "Salón privado").click();
    await expect(owner.locator(".grant")).toContainText("Copia 1");
    await capture(owner, "private-grant");
    await expect(
      (await a.request.get(url)).body().then(pairDigest),
    ).resolves.toEqual(pairDigest(bytes));
    await a.keyboard.press("Enter");
    await expect.poll(async () => (await state(a)).time).toBeGreaterThan(1);
    await a.keyboard.press("Escape");
    await expect(button(a, "Continuar")).toBeFocused();
    await a.keyboard.press("Enter");
    await expect.poll(async () => (await state(a)).time).toBeGreaterThan(1);
    await button(owner, "Retirar").click();
    await expect(a.getByText(/Todo listo/)).toBeVisible();
    expect((await a.request.head(url)).status()).toBe(404);
    expect(
      (
        await owner.request.post(manager + "/manage", {
          headers: { Origin: manager },
          data: stale,
        })
      ).ok(),
    ).toBe(false);
    await choose.selectOption({ index: 1 });
    await title.fill("   ");
    await expect(offer).toBeDisabled();
    await title.fill("Un eco");
    await offer.click();
    await expect(a.getByRole("heading", { name: "Un eco" })).toBeVisible();
    await expect(button(a, "Ver juntos")).toBeFocused();
    await a.keyboard.press("Enter");
    await expect.poll(async () => (await state(a)).frames).toBeGreaterThan(0);
    removePair(fixtureLibrary, id);
    await expect(a.getByText(/Todo listo/)).toBeVisible();
    await expect(a.locator("video,img")).toHaveCount(0);
    await expect(b.getByText(/Todo listo/)).toBeVisible();
  } finally {
    removePair(fixtureLibrary, id);
    await a.context().close();
    await b.context().close();
  }
});
