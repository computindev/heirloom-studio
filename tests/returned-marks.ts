import { expect, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import type { Project } from "../src/schemas/commands";

// Use the real offline family viewer. The file reaching the owner must be
// exactly the one the relative saved, including the seconds on its own clock.
export async function returnedMarks(page: Page, p: Project, frame: number) {
  const movie = p.output!;
  const saved = await page.request.get(
    "/api/media/" + p.id + "/" + movie.id + "?view=1",
  );
  expect(saved.ok()).toBe(true);
  const bytes = await saved.body();
  const household = await page
    .context()
    .browser()!
    .newContext({ offline: true, viewport: { width: 390, height: 780 } });
  const guest = await household.newPage();
  const log: string[] = [];
  guest.on("request", (r) => {
    if (r.url().startsWith("http")) log.push(r.url());
  });
  await guest.goto(pathToFileURL(resolve("public/ver-en-familia.html")).href);
  await guest
    .locator("#film")
    .setInputFiles({ name: "copia.mp4", mimeType: "video/mp4", buffer: bytes });
  const player = guest.locator("video");
  await expect(guest.locator("#keep")).toBeEnabled({ timeout: 10000 });
  for (const [time, choice] of [
    [(frame + 0.3) / 30, "keep"],
    [0.2, "skip"],
  ] as const) {
    await player.evaluate(
      (v: HTMLVideoElement, t) =>
        new Promise<void>((resolve) => {
          v.addEventListener("seeked", () => resolve(), { once: true });
          v.currentTime = t;
        }),
      time,
    );
    await guest.locator("#" + choice).click();
  }
  await guest.locator("#preference").selectOption("this");
  const result = guest.waitForEvent("download");
  await guest.locator("#save").click();
  const json = readFileSync(await (await result).path()!, "utf8");
  expect(log).toEqual([]);
  const data = JSON.parse(json);
  expect(data.sha256).toBe(createHash("sha256").update(bytes).digest("hex"));
  expect(data.marks).toHaveLength(2);
  await household.close();

  const requests: string[] = [];
  page.on("request", (r) =>
    requests.push(r.url() + " " + (r.postData() ?? "")),
  );
  await page.setViewportSize({ width: 320, height: 760 });
  await page.goto("/projects/" + p.id + "/director");
  const bench = page.locator(".bench");
  const title = bench.getByText("Respuesta familiar", { exact: true });
  await expect(title).toBeVisible({ timeout: 7000 });
  await title.click();
  const panel = bench.getByRole("region", { name: "Respuesta familiar" });
  const input = panel.getByLabel("Abrir respuesta");
  const load = (str: string) =>
    input.setInputFiles({
      name: "prueba-no-enviar.json",
      mimeType: "application/json",
      buffer: Buffer.from(str),
    });
  const trial = panel.getByRole("button", { name: "Probar sin la foto" });
  const compare = panel.getByRole("button", { name: "Comparar imágenes" });
  await load(JSON.stringify({ ...data, sha256: "1".repeat(64) }));
  await expect(panel.getByRole("alert")).toContainText("otra copia");
  await expect(trial).toHaveCount(0);
  await load(json);
  await expect(panel).toContainText("Prefiere esta versión");
  const keep = panel.getByRole("button", { name: /Conservar/ }),
    skip = panel.getByRole("button", { name: /Saltar/ });
  await expect(keep).toBeVisible();
  await expect(panel.locator("video")).toHaveCount(0);
  await skip.click();
  const delivered = panel.locator("video");
  await expect(delivered).toHaveJSProperty("paused", true);
  await expect(trial).toHaveCount(0);
  await expect(compare).toHaveCount(0);
  const checking = page.waitForResponse(
    async (r) =>
      r.request().method() === "POST" &&
      !!r.request().postData()?.includes(p.id) &&
      (await r.text().catch(() => "")).includes("masterSha256"),
  );
  await keep.click();
  const inspect = (await checking).url();
  await expect(trial).toBeEnabled();
  await expect(delivered).toHaveJSProperty("paused", true);
  await expect
    .poll(() =>
      delivered.evaluate((v: HTMLVideoElement) =>
        Math.floor(v.currentTime * 30),
      ),
    )
    .toBe(frame);
  await expect(compare).toBeEnabled({ timeout: 3000 });
  const queued = page.waitForResponse((r) => !!r.headers()["x-heirloom-from"]);
  await compare.press("Enter");
  const response = await queued;
  expect(response.ok()).toBe(true);
  expect(response.headers()["cache-control"]).toContain("no-store");
  const from = Number(response.headers()["x-heirloom-from"]);
  const photo = panel.getByRole("button", { name: "Con la foto", exact: true });
  const raw = panel.getByRole("button", { name: "Solo cámara", exact: true });
  const near = panel.getByLabel("Comparar la foto con la cámara");
  await expect(near).toHaveJSProperty("paused", true);
  await expect(photo).toBeFocused();
  await photo.press("ArrowRight");
  await expect(raw).toBeFocused();
  await expect(raw).toHaveAttribute("aria-pressed", "true");
  const clock = () =>
    near.evaluate((v: HTMLVideoElement) => ({
      time: v.currentTime,
      paused: v.paused,
      source: v.src,
      muted: v.muted,
      position: getComputedStyle(v).objectPosition,
    }));
  const marked = await clock();
  expect(Math.floor(marked.time * 30) + from).toBe(frame);
  expect(marked.position).toBe("100% 50%");
  await panel.getByRole("button", { name: "Oír la respuesta" }).click();
  await expect(near).toHaveJSProperty("paused", false);
  const a = await clock();
  await raw.press("ArrowLeft");
  await expect(photo).toBeFocused();
  const b = await clock();
  expect(b).toMatchObject({
    source: marked.source,
    paused: false,
    muted: false,
    position: "0% 50%",
  });
  expect(b.time).toBeGreaterThanOrEqual(a.time);
  await panel.getByRole("button", { name: "Pausar en la marca" }).click();
  await expect(near).toHaveJSProperty("paused", true);
  await expect
    .poll(async () => Math.floor((await clock()).time * 30) + from)
    .toBe(frame);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBe(0);
  await expect(
    bench.getByRole("button", { name: "Deshacer", exact: true }),
  ).toBeDisabled();
  await raw.click();
  await expect(trial).toBeEnabled();
  // The owner asks to try the camera, but opens the withdrawal before
  // the copy check completes. A late successful reply cannot apply the edit.
  let unblock!: () => void, checked!: () => void, done!: () => void;
  const held = new Promise<void>((resolve) => (unblock = resolve));
  const ready = new Promise<void>((resolve) => (checked = resolve));
  const released = new Promise<void>((resolve) => (done = resolve));
  await page.route(
    inspect,
    async (route) => {
      const response = await route.fetch();
      expect(response.ok()).toBe(true);
      checked();
      await held;
      try {
        await route.fulfill({ response });
      } finally {
        done();
      }
    },
    { times: 1 },
  );
  await trial.click();
  await ready;
  await expect(trial).toBeDisabled();
  await expect(photo).toBeDisabled({ timeout: 1500 });
  await expect(raw).toHaveAttribute("aria-pressed", "true");
  await load(JSON.stringify({ ...data, preference: null, marks: [] }));
  await expect(panel).toContainText("Respuesta retirada");
  unblock();
  await released;
  await expect(panel).toContainText("Respuesta retirada");
  await expect(keep).toHaveCount(0);
  await expect(near).toHaveCount(0);
  await expect(delivered).toHaveCount(0);
  await expect(
    bench.getByRole("button", { name: "Guardar y exportar" }),
  ).toHaveCount(0);
  await expect(
    bench.getByRole("button", { name: "Deshacer", exact: true }),
  ).toBeDisabled();
  await load(json);
  await keep.click();
  await expect(trial).toBeEnabled();
  // The verified viewing copy can still be used when only the camera is unavailable.
  for (const [status, text] of [
    [503, "volver a intentarlo"],
    [422, "grabación original"],
  ] as const) {
    await page.route(
      response.url(),
      (route) =>
        route.fulfill({
          status,
          body: "",
          headers: { "x-tss-raw": response.headers()["x-tss-raw"]! },
        }),
      { times: 1 },
    );
    await compare.click();
    await expect(panel.getByRole("alert")).toContainText(text, {
      timeout: 4000,
    });
    await expect(keep).toHaveAttribute("aria-pressed", "true");
    await expect(delivered).toHaveJSProperty("paused", true);
    await expect(compare).toBeFocused();
  }
  await expect(trial).toBeDisabled();
  // Reuse the successful response after cancelling a blocked comparison,
  // exactly as a delayed local media read could finish after the user moved on.
  const receipt = await response.body();
  let resume!: () => void, started!: () => void, finished!: () => void;
  const paused = new Promise<void>((r) => (resume = r));
  const requested = new Promise<void>((r) => (started = r));
  const complete = new Promise<void>((r) => (finished = r));
  await page.route(
    response.url(),
    async (route) => {
      started();
      await paused;
      try {
        await route.fulfill({
          body: receipt,
          status: 200,
          headers: response.headers(),
        });
      } finally {
        finished();
      }
    },
    { times: 1 },
  );
  await compare.click();
  await requested;
  await panel.getByRole("button", { name: "Cancelar comparación" }).click();
  await expect(compare).toBeEnabled();
  await skip.click();
  await expect(skip).toHaveAttribute("aria-pressed", "true");
  resume();
  await complete;
  await expect(near).toHaveCount(0);
  await expect(trial).toHaveCount(0);
  await keep.click();
  await expect(trial).toBeEnabled();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - innerWidth,
    ),
  ).toBe(0);
  await trial.click();
  await expect(panel).toHaveCount(0);
  await expect(
    bench.getByRole("button", { name: "Reproducir montaje", exact: true }),
  ).toBeFocused();
  await expect(bench.getByLabel("Posición del montaje")).toHaveValue(
    String(frame),
  );
  await expect(bench.locator(".monitor video")).toHaveJSProperty(
    "paused",
    true,
  );
  await expect(bench.locator(".monitor .cutawayStill")).toHaveCount(0);
  await expect(bench.locator(".keptPosition")).toContainText(
    "Respuesta protegida",
  );
  const local = () =>
    page.evaluate((id) => sessionStorage.getItem("heirloom:edit:" + id), p.id);
  await expect.poll(local).toBeTruthy();
  const trialRaw = (await local())!;
  expect(trialRaw).not.toContain("screening-response");
  expect(trialRaw).not.toContain("preference");
  expect(JSON.parse(trialRaw).keptMoment).toEqual(p.edl!.keptMoment);
  expect(JSON.parse(trialRaw).acts.flat()[0].cutawayPhotoId).toBeUndefined();
  await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect.poll(local).toBeNull();
  await expect(bench.locator(".monitor .cutawayStill")).toHaveCount(1);
  await expect(
    bench.getByRole("button", { name: "Rehacer", exact: true }),
  ).toBeEnabled();
  await expect(title).toBeVisible({ timeout: 3000 });
  await title.click();
  await expect(keep).toHaveCount(0);
  await load(json);
  await skip.click();
  await expect(trial).toHaveCount(0);
  await expect(delivered).toHaveJSProperty("paused", true);
  await bench.getByRole("button", { name: "Rehacer", exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect.poll(local).toBe(trialRaw);
  await bench.getByRole("button", { name: "Deshacer", exact: true }).click();
  await expect.poll(local).toBeNull();
  expect(requests.join(" ")).not.toMatch(
    /heirloom.screening-response.v1|prueba-no-enviar|%22preference%22/,
  );
}
